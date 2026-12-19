// Templates, their immutable published versions and what each environment serves (build item 3.2).
// All are workspace-owned: `tenant_id` with row-level security (adr/0133).
import { tenantId, tenantPolicy } from '@temenosjs/drizzle/columns';
import { sql } from 'drizzle-orm';
import { index, integer, jsonb, pgTable, text, timestamp, uniqueIndex } from 'drizzle-orm/pg-core';
import { organization, user } from './auth';

const time = (name: string) => timestamp(name, { withTimezone: true });
const workspace = () => tenantId().references(() => organization.id, { onDelete: 'cascade' });

/** A template and its draft, which the editor saves over and over. */
export const template = pgTable(
  'template',
  {
    id: text('id').primaryKey(),
    tenantId: workspace(),
    name: text('name').notNull(),
    /** Where the dashboard files it: `''` for the top, else names joined by `/`, such as `Finance/Invoices`. */
    folder: text('folder').notNull().default(''),
    /** Free labels for filtering, lower case, without duplicates. */
    tags: text('tags').array().notNull().default(sql`'{}'::text[]`),
    /** The draft: compact canonical JSON (model v2). */
    draft: text('draft').notNull(),
    /** Goes up by one on every save; a save names the revision it started from. */
    draftRevision: integer('draft_revision').notNull().default(1),
    createdBy: text('created_by').references(() => user.id, { onDelete: 'set null' }),
    createdAt: time('created_at').notNull().defaultNow(),
    updatedAt: time('updated_at').notNull().defaultNow(),
  },
  (t) => [
    index('template_tenant_idx').on(t.tenantId),
    index('template_folder_idx').on(t.tenantId, t.folder),
    tenantPolicy(),
  ],
).enableRLS();

/**
 * A published version. Never changed once written (a trigger refuses updates): what was published
 * renders the same after any engine upgrade, because it records the engine and profile it was
 * published with and what it requires of them.
 */
export const templateVersion = pgTable(
  'template_version',
  {
    id: text('id').primaryKey(),
    tenantId: workspace(),
    templateId: text('template_id')
      .notNull()
      .references(() => template.id, { onDelete: 'cascade' }),
    /** 1, 2, 3… per template. */
    number: integer('number').notNull(),
    /**
     * The template as compact canonical JSON, exactly as published. Text, not jsonb, so the bytes
     * never change: jsonb would reorder keys and a later canonical form could differ.
     */
    template: text('template').notNull(),
    /** SHA-256 of the compact canonical JSON (`hashTemplate`). */
    hash: text('hash').notNull(),
    engineVersion: text('engine_version').notNull(),
    profile: text('profile').notNull(),
    /** What rendering needs: `{ engine, plugins }` (adr/0055). */
    requires: jsonb('requires').notNull(),
    publishedBy: text('published_by').references(() => user.id, { onDelete: 'set null' }),
    createdAt: time('created_at').notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('template_version_number_idx').on(t.templateId, t.number),
    index('template_version_tenant_idx').on(t.tenantId),
    tenantPolicy(),
  ],
).enableRLS();

/**
 * Which version an environment serves, insert-only: the newest row per template and environment
 * (ids are UUIDv7, so in time order) is current, and the rows before it are the history a rollback goes back through.
 */
export const templateDeployment = pgTable(
  'template_deployment',
  {
    id: text('id').primaryKey(),
    tenantId: workspace(),
    templateId: text('template_id')
      .notNull()
      .references(() => template.id, { onDelete: 'cascade' }),
    /** 'staging' or 'production'; the draft is the third environment and is never deployed. */
    environment: text('environment').notNull(),
    versionId: text('version_id')
      .notNull()
      .references(() => templateVersion.id, { onDelete: 'cascade' }),
    /** Set when this row undid an earlier deployment. */
    rollbackOf: text('rollback_of'),
    deployedBy: text('deployed_by').references(() => user.id, { onDelete: 'set null' }),
    createdAt: time('created_at').notNull().defaultNow(),
  },
  (t) => [
    index('template_deployment_current_idx').on(t.templateId, t.environment, t.id),
    index('template_deployment_tenant_idx').on(t.tenantId),
    tenantPolicy(),
  ],
).enableRLS();
