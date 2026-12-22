// Feedback sent from the studio (adr/0235). A platform table, like abuse reports: staff read it
// across workspaces, and the app role reaches it only through the feedback module.
import { index, pgTable, text, timestamp } from 'drizzle-orm/pg-core';
import { organization, user } from './auth';

const time = (name: string) => timestamp(name, { withTimezone: true });

export const feedback = pgTable(
  'feedback',
  {
    id: text('id').primaryKey(),
    workspaceId: text('workspace_id')
      .notNull()
      .references(() => organization.id, { onDelete: 'cascade' }),
    userId: text('user_id').references(() => user.id, { onDelete: 'set null' }),
    /** problem, idea or other. */
    kind: text('kind').notNull(),
    message: text('message').notNull(),
    /** The screen's route pattern, never a filled-in path. */
    route: text('route').notNull(),
    /** The studio build and browser it was sent from. */
    release: text('release').notNull(),
    browser: text('browser').notNull().default(''),
    /** open or done. */
    status: text('status').notNull().default('open'),
    handledBy: text('handled_by').references(() => user.id, { onDelete: 'set null' }),
    handledAt: time('handled_at'),
    createdAt: time('created_at').notNull().defaultNow(),
  },
  (t) => [index('feedback_status_idx').on(t.status, t.createdAt)],
);
