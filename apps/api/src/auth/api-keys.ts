// The lookup behind `apiKeys()` (adr/0141). A key is found by its hash before its workspace is known:
// the transaction sets `app.api_key_hash`, which the `api_key_lookup` policy lets see that one row.
import { apiKey, embedSession, user } from '@pageloom/db';
import type { ApiKeyLookup, ApiKeyRecord } from '@temenosjs/api-keys';
import { and, eq, isNull, lt, or, sql } from 'drizzle-orm';
import { transaction, withTenant } from 'temenos';
import { db } from '../database/db';

/** What a key carries to its requests, read with `keyOf()`. */
export interface KeyData {
  /** `true` for `sk_test_` keys: free and watermarked. */
  test: boolean;
  /** Every generation with the key uses this environment. */
  environment: 'production' | 'staging' | null;
  /**
   * An embed token (adr/0194): it reaches only this template and the workspace routes the editor
   * needs (`workspaceAccess(..., { embed: true })`).
   */
  embed?: { sessionId: string; templateId: string };
}

/** What an embed token may do: what the editor does. */
export const EMBED_SCOPES = ['read', 'templates'];

/** An embed session's token: the template editor in a partner's iframe, until it expires. */
async function findEmbed(hash: string): Promise<ApiKeyRecord<KeyData> | null> {
  const found = await transaction(async () => {
    await db.execute(sql`select set_config('app.embed_hash', ${hash}, true)`);
    const [found] = await db
      .select({ session: embedSession, email: user.email, name: user.name })
      .from(embedSession)
      .innerJoin(user, eq(user.id, embedSession.createdBy))
      .where(eq(embedSession.hash, hash));
    return found;
  });
  if (!found) return null;
  const { session, email, name } = found;
  if (session.revokedAt || !session.createdBy || session.expiresAt.getTime() <= Date.now()) {
    return null;
  }
  return {
    user: { id: session.createdBy, email, name },
    id: session.id,
    tenant: session.tenantId,
    scopes: EMBED_SCOPES,
    expiresAt: session.expiresAt,
    data: {
      test: false,
      environment: null,
      embed: { sessionId: session.id, templateId: session.templateId },
    },
  };
}

/** `last_used_at` is written at most this often per key. */
const TOUCH_EVERY = '1 minute';

export async function findApiKey(
  hash: string,
  { prefix }: ApiKeyLookup,
): Promise<ApiKeyRecord<KeyData> | null> {
  if (prefix === 'pl_embed') return findEmbed(hash);
  const found = await transaction(async () => {
    await db.execute(sql`select set_config('app.api_key_hash', ${hash}, true)`);
    const [found] = await db
      .select({ key: apiKey, email: user.email, name: user.name })
      .from(apiKey)
      .innerJoin(user, eq(user.id, apiKey.createdBy))
      .where(eq(apiKey.hash, hash));
    return found;
  });
  // A key whose maker was deleted has no one to act for.
  if (!found) return null;
  const { key: row, email, name } = found;
  if (row.prefix !== prefix || row.revokedAt || !row.createdBy) return null;
  const expiresAt = row.expiresAt;
  if (expiresAt && expiresAt.getTime() <= Date.now()) return null;
  await withTenant(row.tenantId, () =>
    transaction(() =>
      db
        .update(apiKey)
        .set({ lastUsedAt: new Date() })
        .where(
          and(
            eq(apiKey.id, row.id),
            or(
              isNull(apiKey.lastUsedAt),
              lt(apiKey.lastUsedAt, sql`now() - ${TOUCH_EVERY}::interval`),
            ),
          ),
        ),
    ),
  );
  return {
    // The key acts for the member who made it; `workspaceAccess()` checks they still belong.
    user: { id: row.createdBy, email, name },
    id: row.id,
    tenant: row.tenantId,
    scopes: row.scopes,
    expiresAt,
    data: {
      test: row.prefix === 'sk_test',
      environment: row.environment as KeyData['environment'],
    },
  };
}
