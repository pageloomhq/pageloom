// Plans, credit packs, renewals and refunds (build item 5.1, adr/0167) with the mock payments
// provider. On a real port against PostgreSQL as the app role.
import { describe, expect, it } from 'bun:test';
import { Payments, provider, runWithContext, withTenant } from 'temenos';
import { hasDatabase } from '../../../test/env';
import { addMember, json, type Session, signUp } from '../../../test/helpers';
import { app } from '../../app';
import { addInterval, billingService } from './billing.service';

const ws = (s: Session) => `/v1/workspaces/${s.workspaceId}`;
const STARTING = Number(process.env.STARTING_CREDITS);
const DAY = 86_400_000;

/** Runs service code as a job would, outside a request. */
const inApp = <T>(fn: () => Promise<T>): Promise<T> => runWithContext(app, fn);

const balance = async (s: Session): Promise<number> =>
  (await json(await s.call(`${ws(s)}/credits`))).balance;
const billing = async (s: Session) => json(await s.call(`${ws(s)}/billing`));

async function setCountry(s: Session, country: string) {
  const r = await s.call(`${ws(s)}/billing/account`, {
    method: 'PUT',
    body: { country, name: 'Acme Ltd' },
  });
  expect(r.status).toBe(200);
  return json(r);
}

/** Starts a checkout and answers the mock payment page; waits until the provider's event is handled. */
async function buy(s: Session, body: unknown, outcome = 'paid', path = 'checkouts') {
  const started = await s.call(`${ws(s)}/billing/${path}`, {
    method: 'POST',
    ...(body ? { body } : {}),
  });
  expect(started.status).toBe(201);
  const ck = await json(started);
  const paymentId = (ck.url as string).split('/').pop() as string;
  const answered = await s.call(`/v1/billing/mock-checkouts/${paymentId}`, { body: { outcome } });
  expect(answered.status).toBe(201);
  const end = Date.now() + 4_000;
  for (;;) {
    const now = await json(await s.call(`${ws(s)}/billing/checkouts/${ck.id}`));
    if (now.status !== 'open' || Date.now() > end) return { ...now, paymentId };
    await Bun.sleep(20);
  }
}

describe('billing helpers', () => {
  it('adds months in UTC, keeping the day or the month end', () => {
    expect(addInterval(new Date('2026-01-31T10:00:00Z'), 'month').toISOString()).toBe(
      '2026-02-28T10:00:00.000Z',
    );
    expect(addInterval(new Date('2026-12-15T00:00:00Z'), 'month').toISOString()).toBe(
      '2027-01-15T00:00:00.000Z',
    );
    expect(addInterval(new Date('2028-02-29T00:00:00Z'), 'year').toISOString()).toBe(
      '2029-02-28T00:00:00.000Z',
    );
  });
});

describe.skipIf(!hasDatabase)('billing', () => {
  it('prices plans and packs in the country’s currency, in whole minor units', async () => {
    const s = await signUp('Cat');
    const india = await json(await s.call('/v1/billing/catalogue?country=in'));
    expect(india).toMatchObject({ country: 'IN', currency: 'INR', provider: 'razorpay' });
    const germany = await json(await s.call('/v1/billing/catalogue?country=DE'));
    expect(germany).toMatchObject({ currency: 'EUR', provider: 'stripe' });
    const anywhere = await json(await s.call('/v1/billing/catalogue'));
    expect(anywhere.currency).toBe('USD');
    const pro = anywhere.plans.find((p: { plan: string }) => p.plan === 'pro');
    expect(pro).toEqual({
      plan: 'pro',
      monthlyCredits: 10_000,
      prices: { month: 7900, year: 79000 },
    });
    for (const list of [india, germany, anywhere]) {
      for (const p of list.plans) expect(Number.isInteger(p.prices.month)).toBe(true);
      for (const p of list.packs) expect(Number.isInteger(p.price)).toBe(true);
    }
    expect((await s.call('/v1/billing/catalogue?country=India')).status).toBe(400);
  });

  it('buys a plan: plan, credits, period and payment once, however often the provider repeats', async () => {
    const s = await signUp('Pam');
    expect(
      (
        await s.call(`${ws(s)}/billing/checkouts`, {
          body: { kind: 'plan', plan: 'pro', interval: 'month' },
        })
      ).status,
    ).toBe(409);
    expect((await setCountry(s, 'IN')).currency).toBe('INR');
    const ck = await buy(s, { kind: 'plan', plan: 'pro', interval: 'month' });
    expect(ck).toMatchObject({
      status: 'paid',
      currency: 'INR',
      amount: 599900,
      description: 'Pro plan, monthly',
    });
    const b = await billing(s);
    expect(b.plan).toBe('pro');
    expect(b.subscription).toMatchObject({
      plan: 'pro',
      interval: 'month',
      status: 'active',
      cancelAtPeriodEnd: false,
    });
    expect(new Date(b.subscription.currentPeriodEnd).getTime()).toBe(
      addInterval(new Date(b.subscription.currentPeriodStart), 'month').getTime(),
    );
    expect(b.payments).toHaveLength(1);
    expect(b.payments[0]).toMatchObject({ status: 'succeeded', credits: 10_000, amount: 599900 });
    expect(await balance(s)).toBe(STARTING + 10_000);
    // The provider sends the same event again: nothing more.
    await inApp(() =>
      billingService.paid({
        paymentId: ck.paymentId,
        reference: ck.id,
        amount: 599900,
        currency: 'INR',
      }),
    );
    expect(await balance(s)).toBe(STARTING + 10_000);
    expect((await billing(s)).payments).toHaveLength(1);
    // Live keys come with a paid plan.
    const key = await s.call(`${ws(s)}/api-keys`, { body: { name: 'live', mode: 'live' } });
    expect(key.status).toBe(201);
    // Same plan again is refused; another currency is refused while the plan runs.
    const again = await s.call(`${ws(s)}/billing/checkouts`, {
      body: { kind: 'plan', plan: 'pro', interval: 'month' },
    });
    expect(again.status).toBe(409);
    expect((await json(again)).code).toBe('ALREADY_ON_PLAN');
    const moved = await s.call(`${ws(s)}/billing/account`, {
      method: 'PUT',
      body: { country: 'US' },
    });
    expect((await json(moved)).code).toBe('CURRENCY_LOCKED');
  });

  it('changes plan when the new one is paid; a declined payment changes nothing', async () => {
    const s = await signUp('Chad');
    await setCountry(s, 'US');
    await buy(s, { kind: 'plan', plan: 'starter', interval: 'month' });
    const declined = await buy(s, { kind: 'plan', plan: 'business', interval: 'year' }, 'declined');
    expect(declined.status).toBe('failed');
    let b = await billing(s);
    expect(b.plan).toBe('starter');
    expect(b.payments[0]).toMatchObject({ status: 'failed', reason: 'failed', credits: 0 });
    const cancelled = await buy(
      s,
      { kind: 'plan', plan: 'business', interval: 'year' },
      'cancelled',
    );
    expect(cancelled.status).toBe('cancelled');
    const paid = await buy(s, { kind: 'plan', plan: 'business', interval: 'year' });
    expect(paid.amount).toBe(249000);
    b = await billing(s);
    expect(b.plan).toBe('business');
    expect(b.subscription).toMatchObject({ plan: 'business', interval: 'year' });
    expect(await balance(s)).toBe(STARTING + 1_000 + 50_000 * 12);
  });

  it('sells credit packs on any plan', async () => {
    const s = await signUp('Pat');
    await setCountry(s, 'GB');
    const ck = await buy(s, { kind: 'credits', pack: 'credits-10k' });
    expect(ck).toMatchObject({
      status: 'paid',
      currency: 'GBP',
      amount: 16900,
      description: '10,000 credits',
    });
    expect(await balance(s)).toBe(STARTING + 10_000);
    expect((await billing(s)).plan).toBe('free');
  });

  it('lets only owners and admins pay; viewers read the plan', async () => {
    const owner = await signUp('Olga');
    const editor = await signUp('Ed');
    await addMember(owner, editor, 'editor');
    const as = { ...editor, workspaceId: owner.workspaceId };
    expect((await as.call(`${ws(owner)}/billing`)).status).toBe(200);
    const r = await as.call(`${ws(owner)}/billing/account`, {
      method: 'PUT',
      body: { country: 'US' },
    });
    expect(r.status).toBe(403);
    expect(
      (
        await as.call(`${ws(owner)}/billing/checkouts`, {
          body: { kind: 'credits', pack: 'credits-1k' },
        })
      ).status,
    ).toBe(403);
    const stranger = await signUp('Stan');
    expect((await stranger.call(`${ws(owner)}/billing`)).status).toBe(404);
  });

  it('never grants for a payment that does not match the checkout', async () => {
    const s = await signUp('Mia');
    await setCountry(s, 'US');
    const ck = await json(
      await s.call(`${ws(s)}/billing/checkouts`, { body: { kind: 'credits', pack: 'credits-1k' } }),
    );
    await inApp(() =>
      billingService.paid({
        paymentId: 'forged',
        reference: ck.id,
        amount: 1,
        currency: 'USD',
      }),
    );
    expect(await balance(s)).toBe(STARTING);
    expect((await json(await s.call(`${ws(s)}/billing/checkouts/${ck.id}`))).status).toBe('open');
  });

  it('takes back refunded credits and ends a refunded plan', async () => {
    const s = await signUp('Ref');
    await setCountry(s, 'FR');
    const pack = await buy(s, { kind: 'credits', pack: 'credits-1k' });
    await inApp(() => provider(Payments).refund(pack.paymentId, {}));
    const plan = await buy(s, { kind: 'plan', plan: 'starter', interval: 'month' });
    await inApp(() => provider(Payments).refund(plan.paymentId, {}));
    const end = Date.now() + 4_000;
    let b = await billing(s);
    while (
      b.payments.filter((p: { status: string }) => p.status === 'refunded').length < 2 &&
      Date.now() < end
    ) {
      await Bun.sleep(20);
      b = await billing(s);
    }
    expect(b.plan).toBe('free');
    expect(b.subscription).toBeNull();
    expect(await balance(s)).toBe(STARTING);
  });

  it('renews: due at the end, kept in the grace days, extended from the old end when paid', async () => {
    const s = await signUp('Ren');
    await setCountry(s, 'BR');
    await buy(s, { kind: 'plan', plan: 'starter', interval: 'month' });
    const first = (await billing(s)).subscription;
    // Too early to renew.
    const early = await s.call(`${ws(s)}/billing/renew`, { method: 'POST' });
    expect((await json(early)).code).toBe('NOTHING_TO_RENEW');
    const end = new Date(first.currentPeriodEnd);
    await inApp(() => billingService.sweep(new Date(end.getTime() + 1_000)));
    let b = await billing(s);
    expect(b.subscription.status).toBe('past_due');
    expect(b.plan).toBe('starter');
    const renewed = await buy(s, undefined, 'paid', 'renew');
    expect(renewed).toMatchObject({ status: 'paid', currency: 'BRL', amount: 9900 });
    b = await billing(s);
    expect(b.subscription).toMatchObject({ status: 'active', id: first.id });
    expect(b.subscription.currentPeriodStart).toBe(first.currentPeriodEnd);
    expect(await balance(s)).toBe(STARTING + 2_000);
    // Unpaid past the grace days: Free.
    const second = new Date(b.subscription.currentPeriodEnd);
    await inApp(() => billingService.sweep(new Date(second.getTime() + 1_000)));
    expect((await billing(s)).subscription.status).toBe('past_due');
    await inApp(() => billingService.sweep(new Date(second.getTime() + 8 * DAY)));
    b = await billing(s);
    expect(b.plan).toBe('free');
    expect(b.subscription).toBeNull();
    // Credits bought stay.
    expect(await balance(s)).toBe(STARTING + 2_000);
  });

  it('cancels at the period end, and takes it back', async () => {
    const s = await signUp('Can');
    await setCountry(s, 'US');
    await buy(s, { kind: 'plan', plan: 'pro', interval: 'year' });
    let b = await json(await s.call(`${ws(s)}/billing/cancel`, { method: 'POST' }));
    expect(b.subscription.cancelAtPeriodEnd).toBe(true);
    b = await json(await s.call(`${ws(s)}/billing/resume`, { method: 'POST' }));
    expect(b.subscription.cancelAtPeriodEnd).toBe(false);
    b = await json(await s.call(`${ws(s)}/billing/cancel`, { method: 'POST' }));
    await inApp(() =>
      billingService.sweep(new Date(new Date(b.subscription.currentPeriodEnd).getTime() + 1)),
    );
    b = await billing(s);
    expect(b.plan).toBe('free');
    expect(b.subscription).toBeNull();
    const audit = await json(await s.call(`${ws(s)}/audit-events?limit=100`));
    const actions = audit.events.map((e: { action: string }) => e.action);
    for (const action of [
      'billing.account_updated',
      'billing.checkout_started',
      'billing.payment_succeeded',
      'billing.canceled',
      'billing.resumed',
      'billing.subscription_ended',
      'workspace.plan_changed',
    ]) {
      expect(actions).toContain(action);
    }
  });

  it('keeps billing rows to their workspace', async () => {
    const a = await signUp('Iso');
    await setCountry(a, 'US');
    const ck = await json(
      await a.call(`${ws(a)}/billing/checkouts`, { body: { kind: 'credits', pack: 'credits-1k' } }),
    );
    const b = await signUp('Late');
    expect((await b.call(`${ws(b)}/billing/checkouts/${ck.id}`)).status).toBe(404);
    const seen = await inApp(() => withTenant(b.workspaceId, () => billingService.overview()));
    expect(seen.account).toBeNull();
  });
});
