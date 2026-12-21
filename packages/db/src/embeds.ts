// Embed sessions (build item 5.13b, adr/0194): a partner's server asks for a short-lived token that
// opens one template in the studio editor inside an iframe on one origin. Only the SHA-256 of the
// token is stored; the token is shown once. Ended and expired sessions stay as rows.
import { tenantId, tenantPolicy } from '@temenosjs/drizzle/columns';
import { index, jsonb, pgTable, text, timestamp, uniqueIndex } from 'drizzle-orm/pg-core';
import { organization, user } from './auth';
import { template } from './templates';

const time = (name: string) => timestamp(name, { withTimezone: true });

export const embedSession = pgTable(
  'embed_session',
  {
    id: text('id').primaryKey(),
    tenantId: tenantId().references(() => organization.id, { onDelete: 'cascade' }),
    templateId: text('template_id')
      .notNull()
      .references(() => template.id, { onDelete: 'cascade' }),
    /** SHA-256 of the whole token, hex. */
    hash: text('hash').notNull(),
    /** The page that may frame the editor: `https://host[:port]`. */
    origin: text('origin').notNull(),
    /** White-label theme: accent colour, radius, font, whether the Pageloom name shows. */
    theme: jsonb('theme').notNull().default({}),
    /** The member the session acts for (the API key's maker): it can do no more than their role. */
    createdBy: text('created_by').references(() => user.id, { onDelete: 'set null' }),
    /** The API key that asked for it, if any. */
    apiKeyId: text('api_key_id'),
    expiresAt: time('expires_at').notNull(),
    revokedAt: time('revoked_at'),
    createdAt: time('created_at').notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('embed_session_hash_idx').on(t.hash),
    index('embed_session_tenant_idx').on(t.tenantId, t.templateId, t.createdAt),
    tenantPolicy(),
  ],
).enableRLS();
