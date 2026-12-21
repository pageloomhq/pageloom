// E-signature requests (adr/0222): a filled version sent to people to sign, in turn or all at once.
// Each signer's link token is stored as its SHA-256 only and made when they are asked to sign. The
// data and the signatures given are kept to render the signed document again on request.
import { tenantId, tenantPolicy } from '@temenosjs/drizzle/columns';
import { index, integer, jsonb, pgTable, text, timestamp, uniqueIndex } from 'drizzle-orm/pg-core';
import { organization, user } from './auth';
import { template } from './templates';

const time = (name: string) => timestamp(name, { withTimezone: true });

export const signingRequest = pgTable(
  'signing_request',
  {
    id: text('id').primaryKey(),
    tenantId: tenantId().references(() => organization.id, { onDelete: 'cascade' }),
    templateId: text('template_id')
      .notNull()
      .references(() => template.id, { onDelete: 'cascade' }),
    /** The version filled, pinned when the request was made. */
    version: integer('version').notNull(),
    name: text('name').notNull(),
    data: jsonb('data').notNull(),
    /** `live` (charged once, when made) or `test` (free, marked TEST). */
    mode: text('mode').notNull(),
    /** `sequential` (one after another, in order) or `parallel` (all asked at once). */
    order: text('order').notNull(),
    /** `pending`, `completed`, `declined` or `canceled`; past `expires_at` a pending one is expired. */
    status: text('status').notNull().default('pending'),
    pages: integer('pages').notNull(),
    createdBy: text('created_by').references(() => user.id, { onDelete: 'set null' }),
    createdAt: time('created_at').notNull().defaultNow(),
    expiresAt: time('expires_at').notNull(),
    completedAt: time('completed_at'),
    closedAt: time('closed_at'),
  },
  (t) => [index('signing_request_tenant_idx').on(t.tenantId, t.createdAt), tenantPolicy()],
).enableRLS();

export const signingSigner = pgTable(
  'signing_signer',
  {
    id: text('id').primaryKey(),
    tenantId: tenantId().references(() => organization.id, { onDelete: 'cascade' }),
    requestId: text('request_id')
      .notNull()
      .references(() => signingRequest.id, { onDelete: 'cascade' }),
    position: integer('position').notNull(),
    name: text('name').notNull(),
    email: text('email').notNull(),
    /** The signature blocks' data paths this signer signs. */
    fields: jsonb('fields').$type<string[]>().notNull(),
    /** SHA-256 of the signer's link token, hex; none until they are asked to sign. */
    hash: text('hash'),
    invitedAt: time('invited_at'),
    viewedAt: time('viewed_at'),
    signedAt: time('signed_at'),
    declinedAt: time('declined_at'),
    declineReason: text('decline_reason'),
    /** What they gave: `{ typed }` or `{ strokes }` (adr/0221). */
    signature: jsonb('signature').$type<{ typed?: string; strokes?: number[][] }>(),
    createdAt: time('created_at').notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('signing_signer_hash_idx').on(t.hash),
    index('signing_signer_request_idx').on(t.requestId, t.position),
    tenantPolicy(),
  ],
).enableRLS();
