// Publishing approvals (build item 5.10a, adr/0185). A template may require approvals before it is
// published: someone asks for review of one draft revision, the named approvers (or, when none are
// named, anyone who may write content) approve or reject it, and publishing needs an approved
// request for the draft as it is.
import { tenantId, tenantPolicy } from '@temenosjs/drizzle/columns';
import { sql } from 'drizzle-orm';
import {
  index,
  integer,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
} from 'drizzle-orm/pg-core';
import { organization, user } from './auth';
import { template } from './templates';

const time = (name: string) => timestamp(name, { withTimezone: true });
const workspace = () => tenantId().references(() => organization.id, { onDelete: 'cascade' });

/** How many approvals a template needs before it is published, and from whom. */
export const approvalRule = pgTable(
  'approval_rule',
  {
    templateId: text('template_id')
      .notNull()
      .references(() => template.id, { onDelete: 'cascade' }),
    tenantId: workspace(),
    /** 0 turns approvals off. */
    required: integer('required').notNull().default(0),
    /** User IDs; empty means anyone who may write content. */
    approvers: text('approvers').array().notNull().default(sql`'{}'::text[]`),
    updatedBy: text('updated_by').references(() => user.id, { onDelete: 'set null' }),
    updatedAt: time('updated_at').notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.templateId] }), tenantPolicy()],
).enableRLS();

/** A request to publish one draft revision. */
export const publishRequest = pgTable(
  'publish_request',
  {
    id: text('id').primaryKey(),
    tenantId: workspace(),
    templateId: text('template_id')
      .notNull()
      .references(() => template.id, { onDelete: 'cascade' }),
    revision: integer('revision').notNull(),
    note: text('note').notNull().default(''),
    /** open, approved, rejected, withdrawn or published. */
    status: text('status').notNull().default('open'),
    requestedBy: text('requested_by').references(() => user.id, { onDelete: 'set null' }),
    /** The version it was published as. */
    version: integer('version'),
    createdAt: time('created_at').notNull().defaultNow(),
    closedAt: time('closed_at'),
  },
  (t) => [
    index('publish_request_template_idx').on(t.tenantId, t.templateId, t.createdAt),
    tenantPolicy(),
  ],
).enableRLS();

/** One person's answer to a request; one per person. */
export const publishReview = pgTable(
  'publish_review',
  {
    id: text('id').primaryKey(),
    tenantId: workspace(),
    requestId: text('request_id')
      .notNull()
      .references(() => publishRequest.id, { onDelete: 'cascade' }),
    reviewerId: text('reviewer_id').references(() => user.id, { onDelete: 'set null' }),
    /** approve or reject. */
    decision: text('decision').notNull(),
    comment: text('comment').notNull().default(''),
    createdAt: time('created_at').notNull().defaultNow(),
  },
  (t) => [uniqueIndex('publish_review_once_idx').on(t.requestId, t.reviewerId), tenantPolicy()],
).enableRLS();
