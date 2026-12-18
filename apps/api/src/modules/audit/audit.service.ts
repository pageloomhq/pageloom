// Reading, exporting and checking the audit log (adr/0139). Writing is `audit()` in common/audit.ts.
import { auditEvent, auditSeal, organization } from '@pageloom/db';
import { and, asc, desc, eq, gt, gte, lt, lte, type SQL } from 'drizzle-orm';
import { cron, type Static, storage, transaction, withTenant } from 'temenos';
import { GENESIS, hashInput, sha256 } from '../../common/audit';
import { db } from '../../database/db';
import type { AuditPage, AuditQuery, Verification } from './audit.schema';

type Row = typeof auditEvent.$inferSelect;
const BATCH = 1_000;

function filters(query: Static<typeof AuditQuery>): SQL[] {
  const where: SQL[] = [];
  if (query.action) where.push(eq(auditEvent.action, query.action));
  if (query.actorId) where.push(eq(auditEvent.actorId, query.actorId));
  if (query.targetType) where.push(eq(auditEvent.targetType, query.targetType));
  if (query.targetId) where.push(eq(auditEvent.targetId, query.targetId));
  if (query.from) where.push(gte(auditEvent.createdAt, query.from));
  if (query.to) where.push(lte(auditEvent.createdAt, query.to));
  return where;
}

const shape = (row: Row) => ({ ...row, changes: (row.changes as Record<string, unknown>) ?? null });

/** Every event after `seq`, oldest first, one batch at a time. */
async function* inOrder(where: SQL[] = []): AsyncGenerator<Row[]> {
  let after = 0;
  for (;;) {
    const rows = await transaction(() =>
      db
        .select()
        .from(auditEvent)
        .where(and(gt(auditEvent.seq, after), ...where))
        .orderBy(asc(auditEvent.seq))
        .limit(BATCH),
    );
    if (rows.length === 0) return;
    yield rows;
    after = (rows.at(-1) as Row).seq;
  }
}

export const auditService = {
  /** Newest first, filtered, in pages of at most 100. */
  async list(query: Static<typeof AuditQuery>): Promise<Static<typeof AuditPage>> {
    const limit = query.limit ?? 50;
    const where = filters(query);
    if (query.before) where.push(lt(auditEvent.seq, query.before));
    const rows = await transaction(() =>
      db
        .select()
        .from(auditEvent)
        .where(and(...where))
        .orderBy(desc(auditEvent.seq))
        .limit(limit + 1),
    );
    const page = rows.slice(0, limit);
    return {
      events: page.map(shape),
      next: rows.length > limit ? (page.at(-1) as Row).seq : null,
    };
  },

  /** The filtered events as JSON lines, oldest first, streamed. */
  export(query: Static<typeof AuditQuery>): Response {
    const where = filters(query);
    const encoder = new TextEncoder();
    const batches = inOrder(where);
    const body = new ReadableStream<Uint8Array>({
      async pull(controller) {
        const next = await batches.next();
        if (next.done) {
          controller.close();
          return;
        }
        controller.enqueue(
          encoder.encode(next.value.map((row) => `${JSON.stringify(shape(row))}\n`).join('')),
        );
      },
    });
    return new Response(body, {
      headers: {
        'content-type': 'application/x-ndjson',
        'content-disposition': 'attachment; filename="audit-events.jsonl"',
      },
    });
  },

  /** Recomputes every hash and link; the first event that does not match breaks the chain. */
  async verify(): Promise<Static<typeof Verification>> {
    let previous = GENESIS;
    let expected = 1;
    let count = 0;
    for await (const rows of inOrder()) {
      for (const row of rows) {
        const valid =
          row.seq === expected &&
          row.prevHash === previous &&
          row.hash === sha256(previous + hashInput(row));
        if (!valid) return { ok: false, events: count, brokenAt: row.seq, lastHash: previous };
        previous = row.hash;
        expected += 1;
        count += 1;
      }
    }
    return { ok: true, events: count, brokenAt: null, lastHash: previous };
  },
};

/** `YYYY-MM-DD` of the UTC day before `now`. */
export function yesterday(now: Date): string {
  return new Date(now.getTime() - 86_400_000).toISOString().slice(0, 10);
}

/**
 * Seals each workspace's chain as it stood at the end of `day`: its last event's seq and hash, in a
 * table row and a file in storage (a write-once bucket in production). Safe to run again.
 */
export async function sealDay(day: string): Promise<number> {
  const end = new Date(`${day}T23:59:59.999Z`);
  const workspaces = await db.select({ id: organization.id }).from(organization);
  let sealed = 0;
  for (const { id } of workspaces) {
    sealed += await withTenant(id, async () => {
      const [last] = await transaction(() =>
        db
          .select({ seq: auditEvent.seq, hash: auditEvent.hash })
          .from(auditEvent)
          .where(lte(auditEvent.createdAt, end))
          .orderBy(desc(auditEvent.seq))
          .limit(1),
      );
      if (!last) return 0;
      const [done] = await transaction(() =>
        db.select({ id: auditSeal.id }).from(auditSeal).where(eq(auditSeal.day, day)),
      );
      if (done) return 0;
      const seal = { workspaceId: id, day, seq: last.seq, hash: last.hash };
      const file = await storage.put(
        new Blob([JSON.stringify(seal)], { type: 'application/json' }),
        { folder: 'audit-seals' },
      );
      await transaction(() =>
        db
          .insert(auditSeal)
          .values({
            id: Bun.randomUUIDv7(),
            day,
            seq: last.seq,
            hash: last.hash,
            fileKey: file.key,
          })
          .onConflictDoNothing(),
      );
      return 1;
    });
  }
  return sealed;
}

/** Every day at 00:15 UTC, the day before is sealed. */
export const sealAuditLog = cron('seal-audit-log', '15 0 * * *', async function sealAuditLog() {
  await sealDay(yesterday(new Date()));
});
