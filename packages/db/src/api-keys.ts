// API keys (build item 3.5 part B, adr/0141): `sk_live_` and `sk_test_` keys of a workspace. Only the
// SHA-256 hash of a key is stored; the key is shown once. Revoked and replaced keys stay as rows.
import { tenantId, tenantPolicy } from '@temenosjs/drizzle/columns';
import { index, pgTable, text, timestamp, uniqueIndex } from 'drizzle-orm/pg-core';
import { organization, user } from './auth';

const time = (name: string) => timestamp(name, { withTimezone: true });

export const apiKey = pgTable(
  'api_key',
  {
    id: text('id').primaryKey(),
    tenantId: tenantId().references(() => organization.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    /** `sk_live` (billed) or `sk_test` (free, watermarked). */
    prefix: text('prefix').notNull(),
    /** SHA-256 of the whole key, hex. */
    hash: text('hash').notNull(),
    /** The key's last 4 characters, to tell keys apart in lists. */
    hint: text('hint').notNull(),
    scopes: text('scopes').array().notNull(),
    /** `production` or `staging`: every generation with the key uses that environment. */
    environment: text('environment'),
    /** The member the key acts for: it can do no more than their role, and stops if they leave. */
    createdBy: text('created_by').references(() => user.id, { onDelete: 'set null' }),
    expiresAt: time('expires_at'),
    revokedAt: time('revoked_at'),
    /** The key that replaced this one when it was renewed. */
    replacedBy: text('replaced_by'),
    lastUsedAt: time('last_used_at'),
    createdAt: time('created_at').notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('api_key_hash_idx').on(t.hash),
    index('api_key_tenant_idx').on(t.tenantId, t.createdAt),
    tenantPolicy(),
  ],
).enableRLS();
