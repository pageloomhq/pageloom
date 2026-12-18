// The audit log (build item 3.6, adr/0139). Insert-only (a trigger refuses updates and deletes) and
// hash-chained per workspace: each row's `hash` covers the previous row's `hash` and its own fields,
// so a changed or missing row breaks the chain from there on.
import { tenantId, tenantPolicy } from '@temenosjs/drizzle/columns';
import { bigint, index, jsonb, pgTable, text, timestamp, uniqueIndex } from 'drizzle-orm/pg-core';
import { organization } from './auth';

const time = (name: string) => timestamp(name, { withTimezone: true, precision: 3 });

export const auditEvent = pgTable(
  'audit_event',
  {
    id: text('id').primaryKey(),
    tenantId: tenantId().references(() => organization.id, { onDelete: 'cascade' }),
    /** Position in the workspace's chain, from 1. */
    seq: bigint('seq', { mode: 'number' }).notNull(),
    /** Such as `template.published` or `member.role_changed`. */
    action: text('action').notNull(),
    /** Who did it: a user id; null for the system. Kept as text, so it outlives the user. */
    actorId: text('actor_id'),
    /** `user`, `admin` (a platform admin acting on the workspace) or `system`. */
    actorType: text('actor_type').notNull(),
    /** What it was done to, such as `template` and its id. */
    targetType: text('target_type').notNull(),
    targetId: text('target_id'),
    /** Changed fields only: `{ field: { before, after } }`. Never secrets or document data. */
    changes: jsonb('changes'),
    ip: text('ip'),
    requestId: text('request_id'),
    createdAt: time('created_at').notNull(),
    prevHash: text('prev_hash').notNull(),
    hash: text('hash').notNull(),
  },
  (t) => [
    uniqueIndex('audit_event_seq_idx').on(t.tenantId, t.seq),
    index('audit_event_tenant_idx').on(t.tenantId, t.createdAt),
    index('audit_event_action_idx').on(t.tenantId, t.action),
    tenantPolicy(),
  ],
).enableRLS();

/** A daily seal: the workspace's last hash, also written to write-once storage. */
export const auditSeal = pgTable(
  'audit_seal',
  {
    id: text('id').primaryKey(),
    tenantId: tenantId().references(() => organization.id, { onDelete: 'cascade' }),
    /** The day sealed, `YYYY-MM-DD` (UTC). */
    day: text('day').notNull(),
    seq: bigint('seq', { mode: 'number' }).notNull(),
    hash: text('hash').notNull(),
    /** Where the seal file is in storage. */
    fileKey: text('file_key'),
    createdAt: time('created_at').notNull().defaultNow(),
  },
  (t) => [uniqueIndex('audit_seal_day_idx').on(t.tenantId, t.day), tenantPolicy()],
).enableRLS();
