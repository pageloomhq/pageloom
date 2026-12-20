// The AI template assistant (build item 5.4, adr/0171): one row per answered turn, for the daily
// limit and the cost of each workspace's use. Insert-only, like usage. Never the messages or the
// template: only counts.
import { tenantId, tenantPolicy } from '@temenosjs/drizzle/columns';
import { index, integer, pgTable, text, timestamp } from 'drizzle-orm/pg-core';
import { organization } from './auth';

export const assistantTurn = pgTable(
  'assistant_turn',
  {
    id: text('id').primaryKey(),
    tenantId: tenantId().references(() => organization.id, { onDelete: 'cascade' }),
    /** Who asked; no foreign key, so the row outlives the user (insert-only). */
    userId: text('user_id'),
    templateId: text('template_id').notNull(),
    /** The model that answered (`mock` until the assistant goes live). */
    model: text('model').notNull(),
    /** Model calls this turn took. */
    steps: integer('steps').notNull(),
    inputTokens: integer('input_tokens').notNull(),
    outputTokens: integer('output_tokens').notNull(),
    /** Editor commands handed back to the studio. */
    commands: integer('commands').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('assistant_turn_tenant_idx').on(t.tenantId, t.createdAt), tenantPolicy()],
).enableRLS();
