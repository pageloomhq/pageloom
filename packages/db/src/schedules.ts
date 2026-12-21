// Scheduled generation (build item 5.2, adr/0168): a template run as a bulk job on a cron schedule,
// from records kept with the schedule (encrypted) or a data link fetched at each run.
import { tenantId, tenantPolicy } from '@temenosjs/drizzle/columns';
import { boolean, index, integer, jsonb, pgTable, text, timestamp } from 'drizzle-orm/pg-core';
import { organization, user } from './auth';
import { dataConnector } from './connectors';
import { template } from './templates';

const time = (name: string) => timestamp(name, { withTimezone: true });

export const schedule = pgTable(
  'schedule',
  {
    id: text('id').primaryKey(),
    tenantId: tenantId().references(() => organization.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    templateId: text('template_id')
      .notNull()
      .references(() => template.id, { onDelete: 'cascade' }),
    /** The deployment it generates from at each run: `production` or `staging`. */
    environment: text('environment').notNull(),
    /** Five-field cron expression, at most once an hour. */
    cron: text('cron').notNull(),
    /** IANA time zone the expression is read in. */
    timeZone: text('time_zone').notNull(),
    /** `records` (kept, encrypted), `url` (fetched at each run) or `connector` (read at each run). */
    source: text('source').notNull(),
    /** The data connector read at each run (source `connector`, adr/0223); in use, it cannot be deleted. */
    connectorId: text('connector_id').references(() => dataConnector.id, { onDelete: 'restrict' }),
    /** The records as encrypted JSON (source `records`). */
    records: text('records'),
    /** The data link (source `url`): JSON records, CSV or .xlsx. */
    url: text('url'),
    /** For a spreadsheet link: sheet, mapping and grouping (adr/0168). */
    sheet: text('sheet'),
    mapping: jsonb('mapping').$type<(string | null)[]>(),
    groupBy: integer('group_by'),
    /** `zip` or `merged`, as for jobs. */
    output: text('output').notNull(),
    nameField: text('name_field'),
    fileName: text('file_name'),
    enabled: boolean('enabled').notNull().default(true),
    /** Delivery targets each run's file is sent to (adr/0169). */
    deliverTo: text('deliver_to').array().notNull().default([]),
    /** When it runs next; null when disabled or the expression has no run within a year. */
    nextRunAt: time('next_run_at'),
    lastRunAt: time('last_run_at'),
    lastJobId: text('last_job_id'),
    /** Why the last run did not start a job: `{ code, message }`. */
    lastError: jsonb('last_error').$type<{ code: string; message: string }>(),
    createdBy: text('created_by').references(() => user.id, { onDelete: 'set null' }),
    createdAt: time('created_at').notNull().defaultNow(),
    updatedAt: time('updated_at').notNull().defaultNow(),
  },
  (t) => [index('schedule_due_idx').on(t.tenantId, t.nextRunAt), tenantPolicy()],
).enableRLS();
