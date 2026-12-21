// Bulk and async generation jobs (build item 3.3, adr/0136). Workspace-owned, with row-level
// security (adr/0133). The records are not kept here: they wait encrypted in storage until the job
// has run, then are deleted.
import { tenantId, tenantPolicy } from '@temenosjs/drizzle/columns';
import {
  bigint,
  boolean,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
} from 'drizzle-orm/pg-core';
import { organization, user } from './auth';
import { template, templateVersion } from './templates';

const time = (name: string) => timestamp(name, { withTimezone: true });

export const generationJob = pgTable(
  'generation_job',
  {
    id: text('id').primaryKey(),
    tenantId: tenantId().references(() => organization.id, { onDelete: 'cascade' }),
    templateId: text('template_id')
      .notNull()
      .references(() => template.id, { onDelete: 'cascade' }),
    versionId: text('version_id')
      .notNull()
      .references(() => templateVersion.id, { onDelete: 'cascade' }),
    /** `zip`: one PDF per record; `merged`: one PDF with every record's pages in order. */
    output: text('output').notNull(),
    /** `queued`, `running`, `succeeded` or `failed`. */
    status: text('status').notNull().default('queued'),
    records: integer('records').notNull(),
    /** Records rendered so far. */
    done: integer('done').notNull().default(0),
    /** The record field each PDF of a zip is named by, if any. */
    nameField: text('name_field'),
    fileName: text('file_name').notNull(),
    /** The records, encrypted in storage, until the job has run. */
    inputKey: text('input_key'),
    /** The finished file in storage. */
    fileKey: text('file_key'),
    fileSize: bigint('file_size', { mode: 'number' }),
    pages: integer('pages'),
    /** Why it failed: `{ code, message, record?, errors? }`. Never the data itself. */
    error: jsonb('error'),
    createdBy: text('created_by').references(() => user.id, { onDelete: 'set null' }),
    /** Started with a test key: free, and every PDF watermarked (adr/0141). */
    test: boolean('test').notNull().default(false),
    /** Delivery targets the finished file is sent to (adr/0169). */
    deliverTo: text('deliver_to').array().notNull().default([]),
    createdAt: time('created_at').notNull().defaultNow(),
    startedAt: time('started_at'),
    finishedAt: time('finished_at'),
    /** When the file is deleted: the workspace's `pdf_expiry_days` after it finished. */
    expiresAt: time('expires_at'),
  },
  (t) => [
    index('generation_job_tenant_idx').on(t.tenantId, t.createdAt),
    index('generation_job_template_idx').on(t.templateId),
    // Open jobs (credit reservations, sweeps) are found by status.
    index('generation_job_status_idx').on(t.tenantId, t.status, t.createdAt),
    tenantPolicy(),
  ],
).enableRLS();
