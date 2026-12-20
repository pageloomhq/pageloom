// The document archive (build item 5.10c, adr/0187): when a workspace turns it on, every PDF it
// generates live is kept, with what made it, until its retention ends. The file is in storage; the
// row records where, its SHA-256 and the caller's reference, never the data it was made from.
import { tenantId, tenantPolicy } from '@temenosjs/drizzle/columns';
import { index, integer, pgTable, text, timestamp } from 'drizzle-orm/pg-core';
import { organization } from './auth';

const time = (name: string) => timestamp(name, { withTimezone: true });

export const archivedDocument = pgTable(
  'archived_document',
  {
    id: text('id').primaryKey(),
    tenantId: tenantId().references(() => organization.id, { onDelete: 'cascade' }),
    /** Kept when the template is deleted: the archive outlives it. */
    templateId: text('template_id'),
    templateName: text('template_name').notNull().default(''),
    version: integer('version'),
    /** generate, job or form. */
    source: text('source').notNull(),
    /** The job, form link or request it came from. */
    sourceId: text('source_id'),
    /** The caller's own reference, such as an invoice number. */
    reference: text('reference'),
    fileKey: text('file_key').notNull(),
    fileName: text('file_name').notNull(),
    contentType: text('content_type').notNull(),
    bytes: integer('bytes').notNull(),
    pages: integer('pages').notNull(),
    sha256: text('sha256').notNull(),
    createdAt: time('created_at').notNull().defaultNow(),
    expiresAt: time('expires_at').notNull(),
  },
  (t) => [
    index('archived_document_created_idx').on(t.tenantId, t.createdAt),
    index('archived_document_template_idx').on(t.tenantId, t.templateId, t.createdAt),
    index('archived_document_reference_idx').on(t.tenantId, t.reference),
    index('archived_document_expires_idx').on(t.expiresAt),
    tenantPolicy(),
  ],
).enableRLS();
