// Plans, credit packs and renewals (build item 5.1, adr/0167). A purchase is a `checkout` row whose id
// is the `reference` given to the payments provider; the provider's `PaymentSucceeded`,
// `PaymentFailed` and `PaymentRefunded` events settle it. Each outcome is one insert-only `payment`
// row (unique per checkout and outcome), so an event delivered twice changes nothing. Plans are kept
// here, not at the provider: a period is paid by a checkout, and a renewal is another checkout.
import {
  billingAccount,
  checkout,
  creditLedger,
  organization,
  payment,
  subscription,
  workspaceSettings,
} from '@pageloom/db';
import { and, desc, eq, ne, sql } from 'drizzle-orm';
import {
  cron,
  logger,
  on,
  PaymentFailed,
  PaymentRefunded,
  PaymentSucceeded,
  Payments,
  provider,
  type Static,
  transaction,
  withTenant,
} from 'temenos';
import { audit } from '../../common/audit';
import {
  type Currency,
  catalogue,
  describePack,
  describePlan,
  type Interval,
  PACK_OFFERS,
  type Pack,
  type PaidPlan,
  planCredits,
  planPrice,
  regionOf,
} from '../../common/billing/catalogue';
import { type Plan, planOf } from '../../common/entitlements';
import { env } from '../../config/env';
import { db } from '../../database/db';
import { creditsService } from '../credits/credits.service';
import { emitWebhook } from '../webhooks/webhooks.service';
import type {
  AccountBody,
  Billing,
  CheckoutBody,
  CheckoutEntry,
  Subscription,
} from './billing.schema';
import { BillingError } from './billing.schema';

const DAY = 86_400_000;
/** A renewal can be paid this many days before the period ends. */
const RENEW_EARLY_DAYS = 7;

/** `d` plus one month or year, in UTC; the 31st becomes the month's last day. */
export function addInterval(d: Date, interval: Interval): Date {
  const day = d.getUTCDate();
  const r = new Date(d);
  r.setUTCDate(1);
  r.setUTCMonth(r.getUTCMonth() + (interval === 'year' ? 12 : 1));
  const last = new Date(Date.UTC(r.getUTCFullYear(), r.getUTCMonth() + 1, 0)).getUTCDate();
  r.setUTCDate(Math.min(day, last));
  return r;
}

type SubscriptionRow = typeof subscription.$inferSelect;
type CheckoutRow = typeof checkout.$inferSelect;

const graceMs = () => env.BILLING_GRACE_DAYS * DAY;

function subscriptionView(row: SubscriptionRow): Static<typeof Subscription> {
  const end = row.currentPeriodEnd;
  return {
    id: row.id,
    plan: row.plan,
    interval: row.interval,
    status: row.status as Static<typeof Subscription>['status'],
    currency: row.currency,
    amount: row.amount,
    currentPeriodStart: row.currentPeriodStart,
    currentPeriodEnd: end,
    cancelAtPeriodEnd: row.cancelAtPeriodEnd,
    renewableFrom: new Date(end.getTime() - RENEW_EARLY_DAYS * DAY),
    endsAt:
      row.status === 'active' && row.cancelAtPeriodEnd ? end : new Date(end.getTime() + graceMs()),
  };
}

function describe(row: Pick<CheckoutRow, 'kind' | 'plan' | 'interval' | 'pack'>): string {
  if (row.kind === 'credits') return describePack(row.pack as Pack);
  const text = describePlan(row.plan as PaidPlan, row.interval as Interval);
  return row.kind === 'renewal' ? `${text} (renewal)` : text;
}

function checkoutView(row: CheckoutRow): Static<typeof CheckoutEntry> {
  return {
    id: row.id,
    kind: row.kind,
    status: row.status,
    currency: row.currency,
    amount: row.amount,
    description: describe(row),
    url: row.url,
    createdAt: row.createdAt,
  };
}

const currentSubscription = async (): Promise<SubscriptionRow | undefined> => {
  const [row] = await db.select().from(subscription).where(ne(subscription.status, 'canceled'));
  return row;
};

/** Sets the workspace's plan (entitlements read it); audited when it changes. */
async function setPlan(workspaceId: string, plan: Plan): Promise<void> {
  const before = await planOf(workspaceId);
  if (before === plan) return;
  await db
    .insert(workspaceSettings)
    .values({ tenantId: workspaceId, plan })
    .onConflictDoUpdate({
      target: workspaceSettings.tenantId,
      set: { plan, updatedAt: new Date() },
    });
  await audit({
    action: 'workspace.plan_changed',
    target: { type: 'workspace', id: workspaceId },
    changes: { plan: { before, after: plan } },
    actor: { id: null, type: 'system' },
  });
  await emitWebhook('billing.plan_changed', { plan, before });
}

/** Ends a subscription now and moves the workspace to Free. */
async function endSubscription(workspaceId: string, row: SubscriptionRow, now: Date, why: string) {
  await db
    .update(subscription)
    .set({ status: 'canceled', canceledAt: now, updatedAt: now })
    .where(eq(subscription.id, row.id));
  await audit({
    action: 'billing.subscription_ended',
    target: { type: 'subscription', id: row.id },
    changes: { status: { before: row.status, after: 'canceled' }, reason: { after: why } },
    actor: { id: null, type: 'system' },
  });
  await setPlan(workspaceId, 'free');
}

/** Adds a plan's credits for one paid period; once per subscription and period. */
async function grantPeriod(workspaceId: string, row: SubscriptionRow): Promise<number> {
  const credits = planCredits(row.plan as PaidPlan, row.interval as Interval);
  await creditsService.grant(workspaceId, credits, {
    source: `plan:${row.id}:${row.currentPeriodStart.toISOString()}`,
    note: describePlan(row.plan as PaidPlan, row.interval as Interval),
  });
  return credits;
}

/** The checkout a provider event names, with its workspace; found before the workspace is known. */
async function checkoutOf(reference: string): Promise<CheckoutRow | undefined> {
  return transaction(async () => {
    await db.execute(sql`select set_config('app.checkout_id', ${reference}, true)`);
    const [row] = await db.select().from(checkout).where(eq(checkout.id, reference));
    return row;
  });
}

interface PaymentEvent {
  paymentId: string;
  reference: string;
  amount: number;
  currency: string;
}

export const billingService = {
  catalogue,

  /** The workspace's plan, billing account, subscription and latest payments. */
  overview(): Promise<Static<typeof Billing>> {
    return transaction(async () => {
      const [settings] = await db.select({ plan: workspaceSettings.plan }).from(workspaceSettings);
      const [account] = await db.select().from(billingAccount);
      const current = await currentSubscription();
      const rows = await db
        .select()
        .from(payment)
        .orderBy(desc(payment.createdAt), desc(payment.id))
        .limit(50);
      return {
        plan: settings?.plan ?? 'free',
        account: account
          ? {
              country: account.country,
              currency: account.currency,
              provider: account.provider,
              name: account.name,
              taxId: account.taxId,
            }
          : null,
        subscription: current ? subscriptionView(current) : null,
        payments: rows.map((row) => ({
          id: row.id,
          checkoutId: row.checkoutId,
          kind: row.kind,
          status: row.status as 'succeeded' | 'failed' | 'refunded',
          currency: row.currency,
          amount: row.amount,
          description: row.description,
          credits: row.credits,
          reason: row.reason,
          createdAt: row.createdAt,
        })),
      };
    });
  },

  /** Sets where the workspace pays from; the country picks the currency and the provider. */
  async setAccount(workspaceId: string, body: Static<typeof AccountBody>) {
    const region = regionOf(body.country);
    await transaction(async () => {
      const [before] = await db.select().from(billingAccount);
      const current = await currentSubscription();
      if (current && current.currency !== region.currency) throw BillingError.CURRENCY_LOCKED();
      const values = {
        country: region.country,
        currency: region.currency,
        provider: region.provider,
        ...(body.name !== undefined && { name: body.name }),
        ...(body.taxId !== undefined && { taxId: body.taxId }),
      };
      await db
        .insert(billingAccount)
        .values({ tenantId: workspaceId, ...values })
        .onConflictDoUpdate({
          target: billingAccount.tenantId,
          set: { ...values, updatedAt: new Date() },
        });
      // The tax id is the customer's own business number, not a secret; it is not copied into the log.
      await audit({
        action: 'billing.account_updated',
        target: { type: 'workspace', id: workspaceId },
        changes: {
          country: { before: before?.country ?? null, after: region.country },
          currency: { before: before?.currency ?? null, after: region.currency },
        },
      });
    });
    return (await this.overview()).account;
  },

  /** Starts a purchase on the provider's page: a plan, or a pack of credits. */
  async startCheckout(
    userId: string,
    workspaceId: string,
    body: Static<typeof CheckoutBody>,
  ): Promise<Static<typeof CheckoutEntry>> {
    if (env.DEPLOYMENT_MODE === 'self-hosted') throw BillingError.PLAN_BY_LICENCE();
    const prepared = await transaction(async () => {
      const [account] = await db.select().from(billingAccount);
      if (!account) throw BillingError.BILLING_ACCOUNT_NEEDED();
      const currency = account.currency as Currency;
      if (body.kind === 'credits') {
        return {
          kind: 'credits' as const,
          pack: body.pack,
          plan: null,
          interval: null,
          subscriptionId: null,
          currency,
          amount: PACK_OFFERS[body.pack].price[currency],
        };
      }
      if ((await planOf(workspaceId)) === 'enterprise') throw BillingError.PLAN_BY_CONTRACT();
      const current = await currentSubscription();
      if (current && current.plan === body.plan && current.interval === body.interval) {
        throw BillingError.ALREADY_ON_PLAN();
      }
      return {
        kind: 'plan' as const,
        pack: null,
        plan: body.plan,
        interval: body.interval,
        subscriptionId: null,
        currency,
        amount: planPrice(body.plan, body.interval, currency),
      };
    });
    return this.open(userId, workspaceId, prepared);
  },

  /** Starts the payment of the plan's next period: in its last days, or while it is past due. */
  async renew(userId: string, workspaceId: string, now = new Date()) {
    const prepared = await transaction(async () => {
      const current = await currentSubscription();
      if (!current || current.cancelAtPeriodEnd) throw BillingError.NOTHING_TO_RENEW();
      const view = subscriptionView(current);
      if (current.status === 'active' && now < view.renewableFrom) {
        throw BillingError.NOTHING_TO_RENEW(
          `The plan can be renewed from ${view.renewableFrom.toISOString().slice(0, 10)}.`,
        );
      }
      return {
        kind: 'renewal' as const,
        pack: null,
        plan: current.plan,
        interval: current.interval,
        subscriptionId: current.id,
        currency: current.currency as Currency,
        amount: current.amount,
      };
    });
    return this.open(userId, workspaceId, prepared);
  },

  /** Writes the checkout, then asks the provider for its page. */
  async open(
    userId: string,
    workspaceId: string,
    prepared: Pick<
      CheckoutRow,
      'kind' | 'pack' | 'plan' | 'interval' | 'subscriptionId' | 'currency' | 'amount'
    >,
  ): Promise<Static<typeof CheckoutEntry>> {
    // 35 characters: the reference a provider takes is at most 40.
    const id = `ck_${Bun.randomUUIDv7().replaceAll('-', '')}`;
    const description = describe(prepared);
    await transaction(async () => {
      await db.insert(checkout).values({
        id,
        ...prepared,
        provider: env.PAYMENTS,
        createdBy: userId,
      });
      await audit({
        action: 'billing.checkout_started',
        target: { type: 'checkout', id },
        changes: {
          kind: { after: prepared.kind },
          description: { after: description },
          amount: { after: prepared.amount },
          currency: { after: prepared.currency },
        },
      });
    });
    const back = `${env.STUDIO_URL}/w/${workspaceId}/billing`;
    // `provider(Payments)` rather than the `payments` proxy: `tmn doctor` (temenos 1.7) counts only
    // @temenosjs/stripe or razorpay as a payments plugin, not the mock that provides the contract here.
    const started = await provider(Payments).checkout({
      amount: prepared.amount,
      currency: prepared.currency,
      reference: id,
      description,
      successUrl: `${back}?checkout=${id}`,
      cancelUrl: back,
    });
    const [row] = await transaction(() =>
      db
        .update(checkout)
        .set({ paymentId: started.id, url: started.url, updatedAt: new Date() })
        .where(eq(checkout.id, id))
        .returning(),
    );
    return checkoutView(row as CheckoutRow);
  },

  async checkout(id: string): Promise<Static<typeof CheckoutEntry>> {
    const [row] = await transaction(() => db.select().from(checkout).where(eq(checkout.id, id)));
    if (!row) throw BillingError.CHECKOUT_NOT_FOUND();
    return checkoutView(row);
  },

  /** Ends the plan when its paid period ends, or takes that back. */
  async setCancel(cancel: boolean) {
    await transaction(async () => {
      const current = await currentSubscription();
      if (!current) throw BillingError.NOTHING_TO_RENEW('There is no plan to cancel.');
      if (current.cancelAtPeriodEnd === cancel) return;
      // A plan past due has nothing left to wait for: cancelling ends it now.
      if (cancel && current.status === 'past_due') {
        await endSubscription(current.tenantId, current, new Date(), 'cancelled');
        return;
      }
      await db
        .update(subscription)
        .set({ cancelAtPeriodEnd: cancel, updatedAt: new Date() })
        .where(eq(subscription.id, current.id));
      await audit({
        action: cancel ? 'billing.canceled' : 'billing.resumed',
        target: { type: 'subscription', id: current.id },
        changes: { cancelAtPeriodEnd: { before: !cancel, after: cancel } },
      });
    });
    return this.overview();
  },

  /** A provider says a checkout was paid. Safe to run twice. */
  async paid(event: PaymentEvent, now = new Date()): Promise<void> {
    const found = await checkoutOf(event.reference);
    if (!found) {
      logger.warn('payment for an unknown checkout', { paymentId: event.paymentId });
      return;
    }
    const workspaceId = found.tenantId;
    await withTenant(workspaceId, () =>
      transaction(async () => {
        const [row] = await db
          .select()
          .from(checkout)
          .where(eq(checkout.id, found.id))
          .for('update');
        if (!row || row.status === 'paid') return;
        if (event.amount !== row.amount || event.currency !== row.currency) {
          // Never grant for a payment that does not match what was asked; support settles it.
          await audit({
            action: 'billing.payment_mismatch',
            target: { type: 'checkout', id: row.id },
            changes: {
              amount: { before: row.amount, after: event.amount },
              currency: { before: row.currency, after: event.currency },
            },
            actor: { id: null, type: 'system' },
          });
          return;
        }
        let credits = 0;
        if (row.kind === 'credits') {
          credits = PACK_OFFERS[row.pack as Pack].credits;
          await creditsService.grant(workspaceId, credits, {
            source: `payment:${row.id}`,
            note: describePack(row.pack as Pack),
          });
        } else {
          const plan = row.plan as PaidPlan;
          const interval = row.interval as Interval;
          const current = await currentSubscription();
          let next: SubscriptionRow;
          if (row.kind === 'renewal' && current && current.id === row.subscriptionId) {
            // The next period starts where the last one ended, even when paid in the grace days.
            const start = current.currentPeriodEnd;
            [next] = (await db
              .update(subscription)
              .set({
                status: 'active',
                currentPeriodStart: start,
                currentPeriodEnd: addInterval(start, interval),
                updatedAt: now,
              })
              .where(eq(subscription.id, current.id))
              .returning()) as [SubscriptionRow];
          } else {
            // A new plan, a change of plan, or a renewal paid after its plan ended: starts now.
            if (current) {
              await db
                .update(subscription)
                .set({ status: 'canceled', canceledAt: now, updatedAt: now })
                .where(eq(subscription.id, current.id));
            }
            [next] = (await db
              .insert(subscription)
              .values({
                id: Bun.randomUUIDv7(),
                tenantId: workspaceId,
                plan,
                interval,
                status: 'active',
                currency: row.currency,
                amount: row.amount,
                currentPeriodStart: now,
                currentPeriodEnd: addInterval(now, interval),
              })
              .returning()) as [SubscriptionRow];
          }
          await setPlan(workspaceId, plan);
          credits = await grantPeriod(workspaceId, next);
        }
        await db.insert(payment).values({
          id: Bun.randomUUIDv7(),
          tenantId: workspaceId,
          checkoutId: row.id,
          provider: row.provider,
          paymentId: event.paymentId,
          kind: row.kind,
          status: 'succeeded',
          currency: row.currency,
          amount: event.amount,
          description: describe(row),
          credits,
        });
        await db
          .update(checkout)
          .set({ status: 'paid', paymentId: event.paymentId, updatedAt: now })
          .where(eq(checkout.id, row.id));
        await audit({
          action: 'billing.payment_succeeded',
          target: { type: 'checkout', id: row.id },
          changes: {
            amount: { after: event.amount },
            currency: { after: event.currency },
            credits: { after: credits },
          },
          actor: { id: null, type: 'system' },
        });
        await emitWebhook('billing.payment_succeeded', {
          checkoutId: row.id,
          kind: row.kind,
          amount: event.amount,
          currency: event.currency,
          credits,
        });
      }),
    );
  },

  /** A provider says a checkout ended unpaid. Safe to run twice. */
  async failed(event: PaymentEvent & { reason: 'failed' | 'expired' | 'cancelled' }) {
    const found = await checkoutOf(event.reference);
    if (!found) return;
    await withTenant(found.tenantId, () =>
      transaction(async () => {
        const [row] = await db
          .select()
          .from(checkout)
          .where(eq(checkout.id, found.id))
          .for('update');
        if (row?.status !== 'open') return;
        await db.insert(payment).values({
          id: Bun.randomUUIDv7(),
          tenantId: row.tenantId,
          checkoutId: row.id,
          provider: row.provider,
          paymentId: event.paymentId,
          kind: row.kind,
          status: 'failed',
          currency: row.currency,
          amount: row.amount,
          description: describe(row),
          reason: event.reason,
        });
        await db
          .update(checkout)
          .set({ status: event.reason, updatedAt: new Date() })
          .where(eq(checkout.id, row.id));
        await audit({
          action: 'billing.payment_failed',
          target: { type: 'checkout', id: row.id },
          changes: { reason: { after: event.reason } },
          actor: { id: null, type: 'system' },
        });
        await emitWebhook('billing.payment_failed', {
          checkoutId: row.id,
          kind: row.kind,
          reason: event.reason,
        });
      }),
    );
  },

  /**
   * A provider says a paid checkout was refunded (from its dashboard, by support). The credits it
   * added are taken back in proportion (the balance may go below zero); a refunded plan ends now.
   * One refund per checkout is recorded.
   */
  async refunded(event: PaymentEvent, now = new Date()) {
    const found = await checkoutOf(event.reference);
    if (!found) return;
    const workspaceId = found.tenantId;
    await withTenant(workspaceId, () =>
      transaction(async () => {
        const [paidRow] = await db
          .select()
          .from(payment)
          .where(and(eq(payment.checkoutId, found.id), eq(payment.status, 'succeeded')));
        if (!paidRow) return;
        const back = Math.min(
          paidRow.credits,
          Math.round((paidRow.credits * event.amount) / Math.max(paidRow.amount, 1)),
        );
        const inserted = await db
          .insert(payment)
          .values({
            id: Bun.randomUUIDv7(),
            tenantId: workspaceId,
            checkoutId: found.id,
            provider: paidRow.provider,
            paymentId: event.paymentId,
            kind: paidRow.kind,
            status: 'refunded',
            currency: event.currency,
            amount: event.amount,
            description: paidRow.description,
            credits: back,
          })
          .onConflictDoNothing()
          .returning({ id: payment.id });
        if (inserted.length === 0) return;
        if (back > 0) {
          await db.insert(creditLedger).values({
            id: Bun.randomUUIDv7(),
            amount: -back,
            kind: 'adjust',
            source: `refund:${found.id}`,
            note: `Refund: ${paidRow.description}`,
          });
        }
        if (paidRow.kind !== 'credits' && event.amount >= paidRow.amount) {
          const current = await currentSubscription();
          if (current) await endSubscription(workspaceId, current, now, 'refunded');
        }
        await audit({
          action: 'billing.refunded',
          target: { type: 'checkout', id: found.id },
          changes: { amount: { after: event.amount }, credits: { after: -back } },
          actor: { id: null, type: 'system' },
        });
      }),
    );
  },

  /**
   * Moves plans along (hourly): a period that ended asks for renewal (`past_due`, plan kept for the
   * grace days) or, when cancelled, ends; a plan past its grace days ends and the workspace is Free.
   */
  async sweep(now = new Date()): Promise<number> {
    const workspaces = await db.select({ id: organization.id }).from(organization);
    let changed = 0;
    for (const { id } of workspaces) {
      changed += await withTenant(id, () =>
        transaction(async () => {
          const current = await currentSubscription();
          if (!current || current.currentPeriodEnd > now) return 0;
          if (current.status === 'active' && current.cancelAtPeriodEnd) {
            await endSubscription(id, current, now, 'cancelled');
            return 1;
          }
          if (current.status === 'active') {
            await db
              .update(subscription)
              .set({ status: 'past_due', updatedAt: now })
              .where(eq(subscription.id, current.id));
            await audit({
              action: 'billing.renewal_due',
              target: { type: 'subscription', id: current.id },
              changes: { status: { before: 'active', after: 'past_due' } },
              actor: { id: null, type: 'system' },
            });
            // Mailing the owners comes with a mail provider; the studio shows a banner.
            await emitWebhook('billing.renewal_due', {
              subscriptionId: current.id,
              endsAt: new Date(current.currentPeriodEnd.getTime() + graceMs()).toISOString(),
            });
            return 1;
          }
          if (current.currentPeriodEnd.getTime() + graceMs() <= now.getTime()) {
            await endSubscription(id, current, now, 'unpaid');
            return 1;
          }
          return 0;
        }),
      );
    }
    return changed;
  },
};

export const billingSweep = cron('billing-sweep', '7 * * * *', async function sweepPlans() {
  await billingService.sweep();
});

/** The provider's word on a checkout; at least once, so each handler is safe to run twice. */
export const paidListener = on(PaymentSucceeded, async function settlePaid(event) {
  await billingService.paid(event);
});
export const failedListener = on(PaymentFailed, async function settleFailed(event) {
  await billingService.failed(event);
});
export const refundedListener = on(PaymentRefunded, async function settleRefunded(event) {
  await billingService.refunded(event);
});
