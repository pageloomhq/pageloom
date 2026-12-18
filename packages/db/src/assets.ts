// Assets (build item 3.8, adr/0142): cleaned images of a workspace, deduplicated by the SHA-256 of
// the normalized file. The bytes are in storage; deleting is soft while a template version uses it.
import { tenantId, tenantPolicy } from '@temenosjs/drizzle/columns';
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
    /** `image` for now; `font` and `pdf` come with 3.8c and backgrounds. */
    kind: text('kind').notNull(),
    name: text('name').notNull(),
    /** SHA-256 of the normalized file, hex: one asset per file per workspace. */
    checksum: text('checksum').notNull(),
    originalKey: text('original_key').notNull(),
    normalizedKey: text('normalized_key').notNull(),
    thumbKey: text('thumb_key'),
    /** Of the normalized file: `image/jpeg` or `image/png`. */
    mime: text('mime').notNull(),
    width: integer('width'),
    height: integer('height'),
    hasAlpha: boolean('has_alpha').notNull().default(false),
    /** Size of the normalized file. */
    bytes: integer('bytes').notNull(),
    /** What the upload was, such as `webp`. */
    sourceFormat: text('source_format'),
    /** `upload` or `url-import`. */
    source: text('source').notNull(),
    /** For URL imports; never shown to other workspaces. */
    sourceUrl: text('source_url'),
    createdBy: text('created_by').references(() => user.id, { onDelete: 'set null' }),
    createdAt: time('created_at').notNull().defaultNow(),
    deletedAt: time('deleted_at'),
  },
  (t) => [
    uniqueIndex('asset_checksum_idx').on(t.tenantId, t.checksum),
    index('asset_tenant_idx').on(t.tenantId, t.createdAt),
    tenantPolicy(),
  ],
).enableRLS();
