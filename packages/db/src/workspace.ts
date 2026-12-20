// Workspace-owned tables. Each has `tenant_id` (the workspace id) and a row-level security policy, so
// a query sees only the rows of the workspace whose transaction it runs in (adr/0133).
import { tenantId, tenantPolicy } from '@temenosjs/drizzle/columns';
import { boolean, integer, jsonb, pgTable, text, timestamp } from 'drizzle-orm/pg-core';
import { organization } from './auth';

/** One row per workspace: settings that apply to all its members. */
export const workspaceSettings = pgTable(
  'workspace_settings',
  {
    tenantId: tenantId()
      .primaryKey()
      .references(() => organization.id, { onDelete: 'cascade' }),
    /** Members without two-factor authentication are refused on this workspace's routes. */
    requireTwoFactor: boolean('require_two_factor').notNull().default(false),
    /** Days a generated PDF is kept (backend.md, Privacy). */
    pdfExpiryDays: integer('pdf_expiry_days').notNull().default(30),
    /** Days generated PDFs are kept in the archive (adr/0187); null keeps none. */
    archiveDays: integer('archive_days'),
    /** The workspace's plan (adr/0138): `free`, `starter`, `pro`, `business` or `enterprise`. */
    plan: text('plan').notNull().default('free'),
    /** A `credits.low` webhook is sent when the balance falls below this (adr/0140); 0 turns it off. */
    creditsLowAt: integer('credits_low_at').notNull().default(10),
    /** Font families every template offers first (fonts.md, brand fonts; adr/0160). */
    brandFonts: text('brand_fonts').array().notNull().default([]),
    /**
     * The design check's settings (adr/0161): the medium, rules turned off and thresholds; what is left
     * out takes the engine's defaults. Checked by the API before it is stored.
     */
    designCheck: jsonb('design_check').$type<Record<string, unknown>>().notNull().default({}),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  () => [tenantPolicy()],
).enableRLS();
