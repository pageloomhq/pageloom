// Trust and safety (build item 5.11b, adr/0189). Platform tables, not workspace-owned: anyone with a
// public form link may report it, and platform staff read reports across workspaces and suspend a
// workspace. The app role reaches them only through the routes that use them.
import { index, pgTable, text, timestamp } from 'drizzle-orm/pg-core';
import { organization, user } from './auth';

const time = (name: string) => timestamp(name, { withTimezone: true });

/** A report from the public about a form link. */
export const abuseReport = pgTable(
  'abuse_report',
  {
    id: text('id').primaryKey(),
    workspaceId: text('workspace_id')
      .notNull()
      .references(() => organization.id, { onDelete: 'cascade' }),
    /** The public form link reported. */
    linkId: text('link_id').notNull(),
    /** spam, phishing, illegal or other. */
    reason: text('reason').notNull(),
    details: text('details').notNull().default(''),
    /** open, dismissed or actioned. */
    status: text('status').notNull().default('open'),
    note: text('note').notNull().default(''),
    decidedBy: text('decided_by').references(() => user.id, { onDelete: 'set null' }),
    decidedAt: time('decided_at'),
    createdAt: time('created_at').notNull().defaultNow(),
  },
  (t) => [index('abuse_report_status_idx').on(t.status, t.createdAt)],
);

/** A workspace staff stopped from generating; it can still sign in, read and export. */
export const workspaceSuspension = pgTable('workspace_suspension', {
  workspaceId: text('workspace_id')
    .primaryKey()
    .references(() => organization.id, { onDelete: 'cascade' }),
  reason: text('reason').notNull(),
  suspendedBy: text('suspended_by').references(() => user.id, { onDelete: 'set null' }),
  suspendedAt: time('suspended_at').notNull().defaultNow(),
});
