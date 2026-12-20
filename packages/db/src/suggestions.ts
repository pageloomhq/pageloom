// Suggested changes to a template (build item 5.9b, adr/0184): a member proposes a whole draft made
// from a known draft revision; someone who may write content accepts it (it becomes the draft, only
// while the draft is still that revision) or rejects it. The author may withdraw it.
import { tenantId, tenantPolicy } from '@temenosjs/drizzle/columns';
import { index, integer, pgTable, text, timestamp } from 'drizzle-orm/pg-core';
import { organization, user } from './auth';
import { template } from './templates';

const time = (name: string) => timestamp(name, { withTimezone: true });

export const templateSuggestion = pgTable(
  'template_suggestion',
  {
    id: text('id').primaryKey(),
    tenantId: tenantId().references(() => organization.id, { onDelete: 'cascade' }),
    templateId: text('template_id')
      .notNull()
      .references(() => template.id, { onDelete: 'cascade' }),
    /** The draft revision the suggestion was made from. */
    baseRevision: integer('base_revision').notNull(),
    /** The suggested draft: compact canonical JSON (model v2). */
    draft: text('draft').notNull(),
    /** What it changes, in the author's words. */
    summary: text('summary').notNull(),
    /** open, accepted, rejected or withdrawn. */
    status: text('status').notNull().default('open'),
    authorId: text('author_id').references(() => user.id, { onDelete: 'set null' }),
    decidedBy: text('decided_by').references(() => user.id, { onDelete: 'set null' }),
    decidedAt: time('decided_at'),
    createdAt: time('created_at').notNull().defaultNow(),
  },
  (t) => [
    index('template_suggestion_template_idx').on(t.tenantId, t.templateId, t.createdAt),
    tenantPolicy(),
  ],
).enableRLS();
