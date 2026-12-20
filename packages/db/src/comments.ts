// Comments on templates (build item 5.9a, adr/0183): threads anchored to a block and, optionally, to a
// range of its text. Replies point at their thread's first comment. Deleted comments keep their row
// (body emptied) so a thread's replies stay in order.
import { tenantId, tenantPolicy } from '@temenosjs/drizzle/columns';
import { index, integer, pgTable, text, timestamp } from 'drizzle-orm/pg-core';
import { organization, user } from './auth';
import { template } from './templates';

const time = (name: string) => timestamp(name, { withTimezone: true });

export const templateComment = pgTable(
  'template_comment',
  {
    id: text('id').primaryKey(),
    tenantId: tenantId().references(() => organization.id, { onDelete: 'cascade' }),
    templateId: text('template_id')
      .notNull()
      .references(() => template.id, { onDelete: 'cascade' }),
    /** The first comment of the thread; null for that first comment itself. */
    threadId: text('thread_id'),
    /** What the thread is about: a block of the draft, and a range of its text (UTF-16 offsets). */
    blockId: text('block_id'),
    start: integer('start'),
    end: integer('end'),
    /** The text the range held when the thread started, so it reads well after edits. */
    quote: text('quote'),
    body: text('body').notNull(),
    authorId: text('author_id').references(() => user.id, { onDelete: 'set null' }),
    /** Threads only: when and by whom it was marked done. */
    resolvedAt: time('resolved_at'),
    resolvedBy: text('resolved_by').references(() => user.id, { onDelete: 'set null' }),
    editedAt: time('edited_at'),
    deletedAt: time('deleted_at'),
    createdAt: time('created_at').notNull().defaultNow(),
  },
  (t) => [
    index('template_comment_template_idx').on(t.tenantId, t.templateId, t.createdAt),
    index('template_comment_thread_idx').on(t.threadId),
    tenantPolicy(),
  ],
).enableRLS();
