// Credits and usage (build item 3.5, adr/0138). Both tables are insert-only: a trigger refuses any
// update or delete, so a balance can only change by a new row. Credits are whole numbers.
import { tenantId, tenantPolicy } from '@temenosjs/drizzle/columns';
import {
  boolean,
  index,
  integer,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
} from 'drizzle-orm/pg-core';
import { organization, user } from './auth';

const time = (name: string) => timestamp(name, { withTimezone: true });

/** Every change of a workspace's credits. The balance is the sum of `amount`. */
export const creditLedger = pgTable(
  'credit_ledger',
  {
    id: text('id').primaryKey(),
    tenantId: tenantId().references(() => organization.id, { onDelete: 'cascade' }),
    /** Positive adds credits, negative takes them. */
    amount: integer('amount').notNull(),
    /** `grant`, `debit`, `refund` or `adjust`. */
    kind: text('kind').notNull(),
    /**
     * What the row is for: `generate:<key>`, `job:<id>`, `start`, `grant:<id>`. One row per kind and
     * source, so a retry can never charge or refund twice.
     */
    source: text('source').notNull(),
    /** Why, for grants and adjustments; never data from a document. */
    note: text('note'),
    createdBy: text('created_by').references(() => user.id, { onDelete: 'set null' }),
    createdAt: time('created_at').notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('credit_ledger_source_idx').on(t.tenantId, t.kind, t.source),
    index('credit_ledger_tenant_idx').on(t.tenantId, t.createdAt),
    tenantPolicy(),
  ],
).enableRLS();

/** One row per successful generation or job: what was made, for usage reports. */
export const usageEvent = pgTable(
  'usage_event',
  {
    id: text('id').primaryKey(),
    tenantId: tenantId().references(() => organization.id, { onDelete: 'cascade' }),
    /** `generate:<key>` or `job:<id>`, the same as its ledger debit. */
    source: text('source').notNull(),
    templateId: text('template_id'),
    version: integer('version'),
    pages: integer('pages').notNull(),
    /** Credits per page: 1 for designed pages (HTML and AI actions are weighted later). */
    weight: integer('weight').notNull().default(1),
    /** Credits charged: pages times weight, 0 for test keys. */
    credits: integer('credits').notNull(),
    /** Made with a test key (free, watermarked). */
    test: boolean('test').notNull().default(false),
    createdAt: time('created_at').notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('usage_event_source_idx').on(t.tenantId, t.source),
    index('usage_event_tenant_idx').on(t.tenantId, t.createdAt),
    tenantPolicy(),
  ],
).enableRLS();
