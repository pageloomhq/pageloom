// Template marketplace (7.x, adr/0224): a workspace lists a published template version for anyone
// to install a copy of. Free sharing only; selling waits for real payments and payouts.
import { tenantId, tenantPolicy } from '@temenosjs/drizzle/columns';
import { sql } from 'drizzle-orm';
import {
  index,
  integer,
  pgPolicy,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
} from 'drizzle-orm/pg-core';
import { organization, user } from './auth';
import { template } from './templates';

const time = (name: string) => timestamp(name, { withTimezone: true });

export const MARKETPLACE_CATEGORIES = [
  'invoices',
  'certificates',
  'letters',
  'reports',
  'resumes',
  'contracts',
  'labels',
  'other',
] as const;

export const marketplaceListing = pgTable(
  'marketplace_listing',
  {
    id: text('id').primaryKey(),
    /** The publishing workspace. */
    tenantId: tenantId().references(() => organization.id, { onDelete: 'cascade' }),
    /** Kept when the template is deleted: the listing holds its own bundle. */
    templateId: text('template_id').references(() => template.id, { onDelete: 'set null' }),
    /** The published version the bundle was made from. */
    version: integer('version').notNull(),
    name: text('name').notNull(),
    /** One line shown in the catalogue. */
    summary: text('summary').notNull(),
    description: text('description').notNull().default(''),
    category: text('category').notNull(),
    tags: text('tags').array().notNull().default([]),
    /** The workspace's name when listed, shown as the publisher. */
    publisher: text('publisher').notNull(),
    /** Storage keys: the template bundle (adr/0192) and the first page as PNG. */
    bundleKey: text('bundle_key').notNull(),
    previewKey: text('preview_key').notNull(),
    /** `listed`, or `removed` by platform staff (kept so it is not listed again unseen). */
    status: text('status').notNull().default('listed'),
    installs: integer('installs').notNull().default(0),
    createdBy: text('created_by').references(() => user.id, { onDelete: 'set null' }),
    createdAt: time('created_at').notNull().defaultNow(),
    updatedAt: time('updated_at').notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('marketplace_listing_template_idx').on(t.templateId),
    index('marketplace_listing_status_idx').on(t.status, t.installs),
    tenantPolicy(),
    // Every workspace sees listed templates.
    pgPolicy('marketplace_listing_public', {
      for: 'select',
      using: sql`status = 'listed'`,
    }),
  ],
).enableRLS();
