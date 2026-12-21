// Webhooks (build item 3.7, adr/0140): endpoints per workspace, the events sent to them
// (insert-only) and each delivery with its attempts.
import { tenantId, tenantPolicy } from '@temenosjs/drizzle/columns';
import { index, integer, jsonb, pgTable, text, timestamp } from 'drizzle-orm/pg-core';
import { organization, user } from './auth';

const time = (name: string) => timestamp(name, { withTimezone: true });

export const webhookEndpoint = pgTable(
  'webhook_endpoint',
  {
    id: text('id').primaryKey(),
    tenantId: tenantId().references(() => organization.id, { onDelete: 'cascade' }),
    url: text('url').notNull(),
    description: text('description'),
    /** Event types sent; empty is every type. */
    events: text('events').array().notNull().default([]),
    /** The signing secret, encrypted (`whsec_...`, shown once). */
    secret: text('secret').notNull(),
    /** The secret before the last rotation, also signing until `previous_until`. */
    previousSecret: text('previous_secret'),
    previousUntil: time('previous_until'),
    /** `active` or `paused` (after 3 days of failures, or by hand). */
    status: text('status').notNull().default('active'),
    pausedReason: text('paused_reason'),
    createdBy: text('created_by').references(() => user.id, { onDelete: 'set null' }),
    createdAt: time('created_at').notNull().defaultNow(),
    updatedAt: time('updated_at').notNull().defaultNow(),
  },
  (t) => [index('webhook_endpoint_tenant_idx').on(t.tenantId), tenantPolicy()],
).enableRLS();

/** What happened, once per event; the same id on every delivery and replay. Never document data. */
export const webhookEvent = pgTable(
  'webhook_event',
  {
    id: text('id').primaryKey(),
    tenantId: tenantId().references(() => organization.id, { onDelete: 'cascade' }),
    type: text('type').notNull(),
    data: jsonb('data').notNull(),
    createdAt: time('created_at').notNull().defaultNow(),
  },
  (t) => [index('webhook_event_tenant_idx').on(t.tenantId, t.createdAt), tenantPolicy()],
).enableRLS();

/** One event to one endpoint: its attempts until it succeeds, gives up, or is replayed. */
export const webhookDelivery = pgTable(
  'webhook_delivery',
  {
    id: text('id').primaryKey(),
    tenantId: tenantId().references(() => organization.id, { onDelete: 'cascade' }),
    endpointId: text('endpoint_id')
      .notNull()
      .references(() => webhookEndpoint.id, { onDelete: 'cascade' }),
    eventId: text('event_id')
      .notNull()
      .references(() => webhookEvent.id, { onDelete: 'cascade' }),
    /** `pending`, `succeeded`, `failed` (gave up) or `skipped` (endpoint paused). */
    status: text('status').notNull().default('pending'),
    attempts: integer('attempts').notNull().default(0),
    /** The last answer's status, or null when none came. */
    responseStatus: integer('response_status'),
    /** Why the last attempt failed: a code such as `TIMEOUT` or `HTTP_500`. Never a response body. */
    lastError: text('last_error'),
    nextAttemptAt: time('next_attempt_at'),
    createdAt: time('created_at').notNull().defaultNow(),
    finishedAt: time('finished_at'),
    /** The delivery this one replays, if any. */
    replayOf: text('replay_of'),
  },
  (t) => [
    index('webhook_delivery_endpoint_idx').on(t.endpointId, t.createdAt),
    index('webhook_delivery_event_idx').on(t.eventId),
    // The sweep for lost deliveries reads pending ones by their next attempt.
    index('webhook_delivery_pending_idx').on(t.tenantId, t.status, t.nextAttemptAt),
    tenantPolicy(),
  ],
).enableRLS();
