// The audit log (build item 3.6, adr/0139). `audit()` writes one event in the caller's transaction,
// chained to the workspace's previous event: `hash = sha256(prevHash + canonical(event))`.
import { AsyncLocalStorage } from 'node:async_hooks';
import { auditEvent } from '@pageloom/db';
import { currentApiKey } from '@temenosjs/api-keys';
import { desc, sql } from 'drizzle-orm';
import { Elysia } from 'elysia';
import { currentTenant, currentUser, transaction, withTenant } from 'temenos';
import { db } from '../database/db';

/** The first event of a workspace chains to this. */
export const GENESIS = '0'.repeat(64);

interface RequestInfo {
  requestId: string | null;
  ip: string | null;
}

const requests = new AsyncLocalStorage<RequestInfo>();

/**
 * Notes each request's id and client address for its audit events. temenos keeps both in its own
 * request context but does not export them yet, so this mirrors how it enters that context.
 */
export const auditContext = new Elysia({ name: 'pageloom:audit-context' }).onRequest(
  ({ request, set, server }) => {
    const requestId = set.headers['x-request-id'];
    requests.enterWith({
      requestId: typeof requestId === 'string' ? requestId : null,
      ip: server?.requestIP(request)?.address ?? null,
    });
  },
);

export type Changes = Record<string, { before?: unknown; after?: unknown }>;

export interface AuditInput {
  /** Such as `template.published`. */
  action: string;
  target: { type: string; id?: string | null };
  /** Changed fields only. Never secrets or document data. */
  changes?: Changes | null;
  /** Default: the logged-in user (`admin` for a platform admin acting on another workspace). */
  actor?: { id: string | null; type: 'user' | 'admin' | 'system' };
}

/** The fields an event's hash covers, in a fixed order. */
export function hashInput(event: {
  seq: number;
  action: string;
  actorId: string | null;
  actorType: string;
  targetType: string;
  targetId: string | null;
  changes: unknown;
  ip: string | null;
  requestId: string | null;
  createdAt: Date;
}): string {
  return canonical([
    event.seq,
    event.action,
    event.actorId,
    event.actorType,
    event.targetType,
    event.targetId,
    event.changes ?? null,
    event.ip,
    event.requestId,
    event.createdAt.toISOString(),
  ]);
}

/** JSON with object keys sorted, so the same event always hashes the same. */
function canonical(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value ?? null);
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  const entries = Object.entries(value as Record<string, unknown>)
    .filter(([, v]) => v !== undefined)
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${canonical(v)}`).join(',')}}`;
}

export const sha256 = (text: string): string =>
  new Bun.CryptoHasher('sha256').update(text).digest('hex');

/** Only the fields whose value changed, as `{ field: { before, after } }`. */
export function diff(
  before: Record<string, unknown> | null | undefined,
  after: Record<string, unknown> | null | undefined,
  fields: readonly string[],
): Changes {
  const changes: Changes = {};
  for (const field of fields) {
    const b = before?.[field] ?? null;
    const a = after?.[field] ?? null;
    if (canonical(b) !== canonical(a)) changes[field] = { before: b, after: a };
  }
  return changes;
}

/**
 * Writes one audit event for the current workspace, in the current transaction (or its own), so
 * the event and the change commit together.
 */
export function audit(input: AuditInput, workspaceId = currentTenant()): Promise<void> {
  if (!workspaceId) throw new Error('audit() needs a workspace');
  return withTenant(workspaceId, () =>
    transaction(async () => {
      // One writer per workspace chain at a time, until commit.
      await db.execute(
        sql`select pg_advisory_xact_lock(hashtextextended(current_setting('app.tenant_id', true), 39))`,
      );
      const [last] = await db
        .select({ seq: auditEvent.seq, hash: auditEvent.hash })
        .from(auditEvent)
        .orderBy(desc(auditEvent.seq))
        .limit(1);
      const user = currentUser();
      const key = currentApiKey();
      const info = requests.getStore();
      const event = {
        seq: (last?.seq ?? 0) + 1,
        action: input.action,
        // A key is the actor of what it does (adr/0141); it acts for the member who made it.
        actorId: input.actor ? input.actor.id : (key?.id ?? user?.id ?? null),
        actorType: input.actor?.type ?? (key ? 'api_key' : user ? 'user' : 'system'),
        targetType: input.target.type,
        targetId: input.target.id ?? null,
        // As stored: JSON, so the hash can be checked again from the row.
        changes:
          input.changes && Object.keys(input.changes).length > 0
            ? (JSON.parse(JSON.stringify(input.changes)) as Changes)
            : null,
        ip: info?.ip ?? null,
        requestId: info?.requestId ?? null,
        // Milliseconds, as stored, so the hash can be checked again from the row.
        createdAt: new Date(Math.floor(Date.now())),
      };
      const prevHash = last?.hash ?? GENESIS;
      await db.insert(auditEvent).values({
        id: Bun.randomUUIDv7(),
        ...event,
        prevHash,
        hash: sha256(prevHash + hashInput(event)),
      });
    }),
  );
}
