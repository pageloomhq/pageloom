// Assets (build item 3.8, adr/0142): cleaned images of a workspace, deduplicated by the SHA-256 of
// the normalized file. The bytes are in storage; deleting is soft while a template version uses it.

import { tenantId, tenantPolicy } from '@temenosjs/drizzle/columns';
import { sql } from 'drizzle-orm';
import {
  boolean,
  index,
  integer,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
} from 'drizzle-orm/pg-core';
import { organization, user } from './auth';

const time = (name: string) => timestamp(name, { withTimezone: true });

export const asset = pgTable(
  'asset',
  {
    id: text('id').primaryKey(),
    tenantId: tenantId().references(() => organization.id, { onDelete: 'cascade' }),
    /** `image` or `font` (3.8c, adr/0144); `pdf` comes with backgrounds. */
    kind: text('kind').notNull(),
    name: text('name').notNull(),
    /** SHA-256 of the normalized file, hex: one asset per file per workspace. */
    checksum: text('checksum').notNull(),
    originalKey: text('original_key').notNull(),
    normalizedKey: text('normalized_key').notNull(),
    thumbKey: text('thumb_key'),
    /** Of the normalized file: `image/jpeg`, `image/png`, `font/ttf` or `font/otf`. */
    mime: text('mime').notNull(),
    width: integer('width'),
    height: integer('height'),
    hasAlpha: boolean('has_alpha').notNull().default(false),
    /** Size of the normalized file. */
    bytes: integer('bytes').notNull(),
    /** What the upload was, such as `webp`. */
    sourceFormat: text('source_format'),
    /** `upload`, `url-import` or `google` (a Google Fonts face). */
    source: text('source').notNull(),
    /** Fonts: the face's OS/2 weight and style; `name` is the family. */
    fontWeight: integer('font_weight'),
    fontStyle: text('font_style'),
    /** For URL imports; never shown to other workspaces. */
    sourceUrl: text('source_url'),
    createdBy: text('created_by').references(() => user.id, { onDelete: 'set null' }),
    /**
     * Templates whose embedded editor (adr/0194) uploaded or imported this file. An embed token sees
     * only these assets and those its template uses, never the rest of the workspace's library.
     */
    embedTemplates: text('embed_templates').array().notNull().default(sql`'{}'::text[]`),
    createdAt: time('created_at').notNull().defaultNow(),
    deletedAt: time('deleted_at'),
  },
  (t) => [
    uniqueIndex('asset_checksum_idx').on(t.tenantId, t.checksum),
    index('asset_tenant_idx').on(t.tenantId, t.createdAt),
    index('asset_font_family_idx').on(t.tenantId, t.kind, t.name),
    tenantPolicy(),
  ],
).enableRLS();
