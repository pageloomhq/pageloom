// Public form links (build item 4.12d, adr/0163): a link anyone can open to fill one template's form
// and get its PDF, charged to the workspace (live) or free and watermarked (test). Only the SHA-256 of
// the link's token is stored; the token is shown once. Revoked links stay as rows.
import { tenantId, tenantPolicy } from '@temenosjs/drizzle/columns';
import { index, integer, pgTable, text, timestamp, uniqueIndex } from 'drizzle-orm/pg-core';
import { organization, user } from './auth';
import { template } from './templates';

const time = (name: string) => timestamp(name, { withTimezone: true });

export const publicLink = pgTable(
  'public_link',
  {
    id: text('id').primaryKey(),
    tenantId: tenantId().references(() => organization.id, { onDelete: 'cascade' }),
    templateId: text('template_id')
      .notNull()
      .references(() => template.id, { onDelete: 'cascade' }),
    /** What the link is for, shown in the studio's list only. */
    name: text('name').notNull(),
    /** `production` or `staging`: the link fills what that environment serves now. */
    environment: text('environment').notNull(),
    /** `live` (charged) or `test` (free, watermarked). */
    mode: text('mode').notNull(),
    /** SHA-256 of the whole token, hex. */
    hash: text('hash').notNull(),
    /** The token's first characters, to tell links apart in lists. */
    hint: text('hint').notNull(),
    createdBy: text('created_by').references(() => user.id, { onDelete: 'set null' }),
    expiresAt: time('expires_at'),
    /** After this many PDFs the link stops. */
    maxUses: integer('max_uses'),
    uses: integer('uses').notNull().default(0),
    revokedAt: time('revoked_at'),
    createdAt: time('created_at').notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('public_link_hash_idx').on(t.hash),
    index('public_link_tenant_idx').on(t.tenantId, t.templateId, t.createdAt),
    tenantPolicy(),
  ],
).enableRLS();
