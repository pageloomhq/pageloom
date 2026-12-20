// Delivery (build item 5.3, adr/0169): where a finished job's file goes besides its link. A target is
// an email list or an S3-compatible bucket; a delivery is one job's file sent to one target.
import { tenantId, tenantPolicy } from '@temenosjs/drizzle/columns';
import {
  boolean,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
} from 'drizzle-orm/pg-core';
import { organization, user } from './auth';
import { generationJob } from './jobs';

const time = (name: string) => timestamp(name, { withTimezone: true });

/** Settings of a target, never secrets: `secret` holds those, encrypted. */
export type DeliveryConfig =
  | {
      kind: 'email';
      /** Up to 10 addresses. */
      to: string[];
      subject: string;
      message: string;
      replyTo: string | null;
    }
  | {
      kind: 's3';
      /** https origin, such as `https://s3.eu-central-1.amazonaws.com`. */
      endpoint: string;
      region: string;
      bucket: string;
      /** Key prefix, such as `invoices/`; may hold `{date}`. */
      prefix: string;
      accessKeyId: string;
      /** `https://endpoint/bucket/key` instead of `https://bucket.endpoint/key`. */
      pathStyle: boolean;
    };

export const deliveryTarget = pgTable(
  'delivery_target',
  {
    id: text('id').primaryKey(),
    tenantId: tenantId().references(() => organization.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    /** `email` or `s3`. */
    kind: text('kind').notNull(),
    config: jsonb('config').$type<DeliveryConfig>().notNull(),
    /** Encrypted secrets (the S3 secret access key); null for email. */
    secret: text('secret'),
    enabled: boolean('enabled').notNull().default(true),
    /** The last failure, `{ code, message }`, cleared by a success. */
    lastError: jsonb('last_error').$type<{ code: string; message: string }>(),
    lastUsedAt: time('last_used_at'),
    createdBy: text('created_by').references(() => user.id, { onDelete: 'set null' }),
    createdAt: time('created_at').notNull().defaultNow(),
  },
  (t) => [index('delivery_target_tenant_idx').on(t.tenantId, t.createdAt), tenantPolicy()],
).enableRLS();

export const delivery = pgTable(
  'delivery',
  {
    id: text('id').primaryKey(),
    tenantId: tenantId().references(() => organization.id, { onDelete: 'cascade' }),
    jobId: text('job_id')
      .notNull()
      .references(() => generationJob.id, { onDelete: 'cascade' }),
    /** Kept when the target is deleted, so the job still shows where its file went. */
    targetId: text('target_id').references(() => deliveryTarget.id, { onDelete: 'set null' }),
    targetName: text('target_name').notNull(),
    kind: text('kind').notNull(),
    /** `queued`, `sent` or `failed`. */
    status: text('status').notNull().default('queued'),
    attempts: integer('attempts').notNull().default(0),
    /** Where it went: the object key, or how many addresses were mailed. */
    detail: jsonb('detail').$type<Record<string, unknown>>(),
    error: jsonb('error').$type<{ code: string; message: string }>(),
    sentAt: time('sent_at'),
    createdAt: time('created_at').notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('delivery_job_target_idx').on(t.jobId, t.targetId),
    index('delivery_tenant_idx').on(t.tenantId, t.createdAt),
    tenantPolicy(),
  ],
).enableRLS();

/** Addresses that asked for no more mail from a workspace (one-click unsubscribe). */
export const mailSuppression = pgTable(
  'mail_suppression',
  {
    tenantId: tenantId().references(() => organization.id, { onDelete: 'cascade' }),
    /** Lower case. */
    email: text('email').notNull(),
    reason: text('reason').notNull(),
    createdAt: time('created_at').notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.tenantId, t.email] }), tenantPolicy()],
).enableRLS();
