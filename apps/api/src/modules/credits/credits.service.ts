// Credits and usage (adr/0138). Every function runs as the current workspace (the path's tenant, or
// `withTenant` in a job). A workspace's credit changes are serialised by a transaction lock, and the
// ledger's unique (kind, source) makes a second charge of the same thing impossible.
import { creditLedger, organization, usageEvent, workspaceSettings } from '@pageloom/db';
import { and, desc, eq, like, sql } from 'drizzle-orm';
import {
  job,
  logger,
  NotFoundException,
  queue,
  type Static,
  transaction,
  withTenant,
} from 'temenos';
import { audit } from '../../common/audit';
import { env } from '../../config/env';
import { db } from '../../database/db';
import { emitWebhook } from '../webhooks/webhooks.service';
import type { Credits, UsageEntry } from './credits.schema';
import { CreditsError } from './credits.schema';

/** Waits for, then holds until commit, the lock on this workspace's credits. */
const lockCredits = () =>
  db.execute(
    sql`select pg_advisory_xact_lock(hashtextextended(current_setting('app.tenant_id', true), 38))`,
  );

const sumBalance = async (): Promise<number> => {
  const [row] = await db
    .select({ balance: sql<string | null>`sum(${creditLedger.amount})` })
    .from(creditLedger);
  return Number(row?.balance ?? 0);
};

/** Sends `credits.low` when a debit takes the balance from at or above the workspace's mark to below it. */
async function warnIfLow(before: number, after: number): Promise<void> {
  const [settings] = await db
    .select({ lowAt: workspaceSettings.creditsLowAt })
    .from(workspaceSettings);
  const lowAt = settings?.lowAt ?? 0;
  if (lowAt > 0 && before >= lowAt && after < lowAt) {
    await emitWebhook('credits.low', { balance: after, threshold: lowAt });
  }
}

export interface Charge {
  /** What is charged for, such as `generate:<idempotency key>`; one debit per source. */
  source: string;
  pages: number;
  /** Credits per page. */
  weight?: number;
  templateId?: string;
  version?: number;
  /** Made with a test key: recorded as usage, never charged (adr/0141). */
  test?: boolean;
}

export interface Held {
  /** The source the debit was written under (a retry after a refund gets its own). */
  source: string;
  /** False when this source was already charged and not refunded: a replay, free. */
  charged: boolean;
}

/** Credits are spent only in the cloud; self-hosted, usage is counted but nothing is debited (adr/0190). */
const metered = () => env.DEPLOYMENT_MODE === 'cloud';

export const creditsService = {
  /** Credits left in the current workspace. */
  balance(): Promise<number> {
    return transaction(sumBalance);
  },

  /** Refuses with 402 when the workspace has fewer than `credits` (at least 1) left. */
  async require(credits: number): Promise<void> {
    if (!metered()) return;
    const balance = await this.balance();
    if (balance < Math.max(credits, 1)) {
      throw CreditsError.CREDITS_EXHAUSTED(undefined, {
        details: { balance, needed: Math.max(credits, 1) },
      });
    }
  },

  /**
   * Call inside the transaction that adds a job: refuses with 402 unless the balance covers
   * `credits` plus what `unfinished()` counts (the queued and running jobs), so parallel jobs
   * cannot overdraw it (adr/0150). The lock holds until that transaction ends.
   */
  async reserve(credits: number, unfinished: () => Promise<number>): Promise<void> {
    if (!metered()) return;
    await lockCredits();
    const needed = Math.max(credits, 1) + (await unfinished());
    const balance = await sumBalance();
    if (balance < needed) {
      throw CreditsError.CREDITS_EXHAUSTED(undefined, { details: { balance, needed } });
    }
  },

  /**
   * Takes the credits of a direct generation before its first byte (402 when too few). The same
   * source charged before and not refunded is a replay: nothing is taken. One refunded is charged
   * again under `<source>~<n>`.
   */
  hold(charge: Charge, options: { keyPrefix?: string | undefined } = {}): Promise<Held> {
    const credits = charge.pages * (charge.weight ?? 1);
    // Self-hosted deployments pay by licence: nothing is held, so a refund finds nothing.
    if (!metered()) return Promise.resolve({ source: charge.source, charged: false });
    return transaction(async () => {
      await lockCredits();
      // The key was used before for another request: refused, never a free replay (adr/0150).
      if (options.keyPrefix) {
        const [other] = await db
          .select({ source: creditLedger.source })
          .from(creditLedger)
          .where(
            and(
              eq(creditLedger.kind, 'debit'),
              like(creditLedger.source, `${options.keyPrefix}%`),
              sql`${creditLedger.source} <> ${charge.source}`,
              sql`${creditLedger.source} not like ${`${charge.source}~%`}`,
            ),
          )
          .limit(1);
        if (other) throw CreditsError.IDEMPOTENCY_KEY_REUSED();
      }
      const earlier = await db
        .select({ kind: creditLedger.kind, source: creditLedger.source })
        .from(creditLedger)
        .where(
          and(
            eq(creditLedger.kind, 'debit'),
            sql`(${creditLedger.source} = ${charge.source} or ${creditLedger.source} like ${`${charge.source}~%`})`,
          ),
        );
      const sources = earlier.map((row) => row.source);
      if (sources.length > 0) {
        const refunded = await db
          .select({ source: creditLedger.source })
          .from(creditLedger)
          .where(
            and(
              eq(creditLedger.kind, 'refund'),
              sql`(${creditLedger.source} = ${charge.source} or ${creditLedger.source} like ${`${charge.source}~%`})`,
            ),
          );
        const back = new Set(refunded.map((row) => row.source));
        const open = sources.find((source) => !back.has(source));
        if (open) return { source: open, charged: false };
      }
      const source = sources.length === 0 ? charge.source : `${charge.source}~${sources.length}`;
      const balance = await sumBalance();
      if (balance < credits) {
        throw CreditsError.CREDITS_EXHAUSTED(undefined, { details: { balance, needed: credits } });
      }
      await db
        .insert(creditLedger)
        .values({ id: Bun.randomUUIDv7(), amount: -credits, kind: 'debit', source });
      await warnIfLow(balance, balance - credits);
      return { source, charged: true };
    });
  },

  /** Gives back a held debit whose PDF was not made. Doing it twice changes nothing. */
  refund(source: string): Promise<void> {
    return transaction(async () => {
      const [debit] = await db
        .select({ amount: creditLedger.amount })
        .from(creditLedger)
        .where(and(eq(creditLedger.kind, 'debit'), eq(creditLedger.source, source)));
      if (!debit) return;
      await db
        .insert(creditLedger)
        .values({ id: Bun.randomUUIDv7(), amount: -debit.amount, kind: 'refund', source })
        .onConflictDoNothing();
    });
  },

  /**
   * Records what was made. With `debit`, also takes its credits without a balance check (a job's
   * pages are known only at its end). Call it inside the transaction that records the outcome;
   * a second call for the same source changes nothing.
   */
  async record(charge: Charge, options: { debit: boolean }): Promise<void> {
    const credits = charge.test ? 0 : charge.pages * (charge.weight ?? 1);
    await transaction(async () => {
      await lockCredits();
      const [usage] = await db
        .insert(usageEvent)
        .values({
          id: Bun.randomUUIDv7(),
          source: charge.source,
          templateId: charge.templateId ?? null,
          version: charge.version ?? null,
          pages: charge.pages,
          weight: charge.weight ?? 1,
          credits,
          test: charge.test ?? false,
        })
        .onConflictDoNothing()
        .returning({ id: usageEvent.id });
      if (!usage || !options.debit || credits === 0 || !metered()) return;
      const balance = await sumBalance();
      const debited = await db
        .insert(creditLedger)
        .values({ id: Bun.randomUUIDv7(), amount: -credits, kind: 'debit', source: charge.source })
        .onConflictDoNothing()
        .returning({ id: creditLedger.id });
      if (debited.length > 0) await warnIfLow(balance, balance - credits);
    });
  },

  /** Adds credits to a workspace: its starting credits, or a platform admin's grant. */
  async grant(
    workspaceId: string,
    amount: number,
    options: { source: string; note: string; by?: string },
  ): Promise<void> {
    const [found] = await db
      .select({ id: organization.id })
      .from(organization)
      .where(eq(organization.id, workspaceId));
    if (!found) throw new NotFoundException('Workspace not found');
    return withTenant(workspaceId, () =>
      transaction(async () => {
        await lockCredits();
        const inserted = await db
          .insert(creditLedger)
          .values({
            id: Bun.randomUUIDv7(),
            amount,
            kind: 'grant',
            source: options.source,
            note: options.note,
            createdBy: options.by ?? null,
          })
          .onConflictDoNothing()
          .returning({ id: creditLedger.id });
        if (inserted.length === 0) return;
        await audit({
          action: 'credits.granted',
          target: { type: 'workspace', id: workspaceId },
          changes: { credits: { after: amount }, note: { after: options.note } },
          actor: options.by ? { id: options.by, type: 'admin' } : { id: null, type: 'system' },
        });
        await emitWebhook('credits.granted', { amount, balance: await sumBalance() });
      }),
    );
  },

  /** The balance, plan and latest ledger rows of the current workspace. */
  overview(): Promise<Static<typeof Credits>> {
    return transaction(async () => {
      const [settings] = await db.select({ plan: workspaceSettings.plan }).from(workspaceSettings);
      const entries = await db
        .select({
          id: creditLedger.id,
          amount: creditLedger.amount,
          kind: creditLedger.kind,
          source: creditLedger.source,
          note: creditLedger.note,
          createdAt: creditLedger.createdAt,
        })
        .from(creditLedger)
        .orderBy(desc(creditLedger.createdAt), desc(creditLedger.id))
        .limit(50);
      return {
        balance: await sumBalance(),
        plan: settings?.plan ?? 'free',
        entries: entries as Static<typeof Credits>['entries'],
      };
    });
  },

  /** The latest usage of the current workspace, newest first. */
  usage(): Promise<Static<typeof UsageEntry>[]> {
    return transaction(() =>
      db
        .select({
          source: usageEvent.source,
          templateId: usageEvent.templateId,
          version: usageEvent.version,
          pages: usageEvent.pages,
          credits: usageEvent.credits,
          test: usageEvent.test,
          createdAt: usageEvent.createdAt,
        })
        .from(usageEvent)
        .orderBy(desc(usageEvent.createdAt), desc(usageEvent.id))
        .limit(100),
    );
  },
};

/**
 * Gives a held debit back from a background job, tried again until it works: a refund that failed
 * in the request (the database was busy) must not leave someone paying for a PDF they never got.
 * Runs in the workspace that added it; a refund done twice changes nothing.
 */
export const refundJob = job(
  'refund-credits',
  async ({ source }: { source: string }) => {
    await creditsService.refund(source);
  },
  { retry: { attempts: 10, backoff: 'exponential', delay: 30 } },
);

/** Waits between tries of a refund that neither the database nor the queue would take: 2 hours in all. */
const REFUND_WAITS_MS = [5_000, 30_000, 60_000, ...Array<number>(12).fill(600_000)];

/** Refunds now, or hands the refund to `refundJob`. False when the database and the queue both failed. */
async function refundOrQueue(source: string): Promise<boolean> {
  try {
    await creditsService.refund(source);
    return true;
  } catch (error) {
    logger.warn('refund failed; adding it to the queue', { source, error: messageOf(error) });
  }
  try {
    // Not in a transaction, which would need the database that just failed.
    await queue.add(refundJob, { source }, { key: `refund:${source}` });
    return true;
  } catch (error) {
    logger.warn('refund could not be queued', { source, error: messageOf(error) });
    return false;
  }
}

/**
 * Refunds now, or, when that fails, from `refundJob`. With Redis down too, it keeps trying from
 * memory in the background (adr/0239). Call inside the workspace. Never throws: the caller is
 * already answering with the original failure.
 */
export async function refundSoon(source: string, waits = REFUND_WAITS_MS): Promise<void> {
  if (await refundOrQueue(source)) return;
  const [wait, ...rest] = waits;
  if (wait === undefined) {
    logger.error('refund given up', { source });
    return;
  }
  // The timer keeps the workspace it was set in, and does not hold up a stopping process.
  setTimeout(() => void refundSoon(source, rest), wait).unref();
}

const messageOf = (error: unknown) => (error instanceof Error ? error.message : String(error));
