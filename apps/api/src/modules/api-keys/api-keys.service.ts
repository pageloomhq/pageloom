// API keys of a workspace (build item 3.5 part B, adr/0141). The key is shown once; only its SHA-256
// hash is stored. A key acts for the member who made it, within its scopes.
import { apiKey, organization } from '@pageloom/db';
import { generateApiKey } from '@temenosjs/api-keys';
import { and, desc, eq, gt, isNull, or } from 'drizzle-orm';
import { currentTenant, NotFoundException, type Static, transaction } from 'temenos';
import { keyOf } from '../../common/api-key';
import { audit } from '../../common/audit';
import { can } from '../../common/entitlements';
import { db } from '../../database/db';
import { CreditsError } from '../credits/credits.schema';
import { emitWebhook } from '../webhooks/webhooks.service';
import { type ApiKey, ApiKeyError, type ApiKeyWithSecret, type NewApiKey } from './api-keys.schema';

/** Active keys one workspace may have. */
export const MOST_KEYS = 50;
const DEFAULT_GRACE_HOURS = 24;

type Row = typeof apiKey.$inferSelect;

function shape(row: Row): Static<typeof ApiKey> {
  const now = Date.now();
  const status = row.revokedAt
    ? 'revoked'
    : row.expiresAt && row.expiresAt.getTime() <= now
      ? 'expired'
      : 'active';
  return {
    id: row.id,
    name: row.name,
    mode: row.prefix === 'sk_live' ? 'live' : 'test',
    preview: `${row.prefix}_…${row.hint}`,
    scopes: row.scopes,
    environment: row.environment as Static<typeof ApiKey>['environment'],
    createdBy: row.createdBy,
    createdAt: row.createdAt,
    expiresAt: row.expiresAt,
    revokedAt: row.revokedAt,
    replacedBy: row.replacedBy,
    lastUsedAt: row.lastUsedAt,
    status,
  };
}

async function keyRow(keyId: string): Promise<Row> {
  const [row] = await db.select().from(apiKey).where(eq(apiKey.id, keyId));
  if (!row) throw new NotFoundException('API key not found');
  return row;
}

const active = () =>
  and(isNull(apiKey.revokedAt), or(isNull(apiKey.expiresAt), gt(apiKey.expiresAt, new Date())));

/** Inserts a key and answers it with its secret, the only time the secret is seen. */
async function insertKey(
  values: Omit<typeof apiKey.$inferInsert, 'id' | 'hash' | 'hint'>,
): Promise<Static<typeof ApiKeyWithSecret>> {
  const { key, hash } = generateApiKey(values.prefix);
  const [row] = await db
    .insert(apiKey)
    .values({ ...values, id: Bun.randomUUIDv7(), hash, hint: key.slice(-4) })
    .returning();
  return { ...shape(row as Row), key };
}

export const apiKeysService = {
  /**
   * The key this request carries and its workspace: how Zapier, Make and n8n test a connection
   * and learn the workspace (adr/0170). A browser session has no key: 404.
   */
  async current() {
    const key = keyOf();
    if (!key?.tenant || !key.id) throw ApiKeyError.NOT_A_KEY();
    const [workspace] = await db
      .select({ name: organization.name })
      .from(organization)
      .where(eq(organization.id, key.tenant));
    const [row] = await transaction(() =>
      db
        .select({ name: apiKey.name })
        .from(apiKey)
        .where(eq(apiKey.id, key.id as string)),
    );
    return {
      keyId: key.id,
      name: row?.name ?? '',
      workspaceId: key.tenant,
      workspaceName: workspace?.name ?? '',
      scopes: [...(key.scopes ?? [])],
      test: key.data?.test === true,
    };
  },

  async create(
    userId: string,
    body: Static<typeof NewApiKey>,
  ): Promise<Static<typeof ApiKeyWithSecret>> {
    const workspaceId = currentTenant() as string;
    if (body.mode === 'live' && !(await can(workspaceId, 'liveKeys'))) {
      throw CreditsError.PLAN_LIMIT('This plan has test keys only; upgrade for live keys.');
    }
    if (body.expiresAt && body.expiresAt.getTime() <= Date.now()) {
      throw ApiKeyError.KEY_INACTIVE('The expiry is in the past.');
    }
    return transaction(async () => {
      const count = await db.$count(apiKey, active());
      if (count >= MOST_KEYS) throw ApiKeyError.TOO_MANY_KEYS();
      const created = await insertKey({
        name: body.name,
        prefix: body.mode === 'live' ? 'sk_live' : 'sk_test',
        scopes: body.scopes ?? ['read', 'generate'],
        environment: body.environment ?? null,
        expiresAt: body.expiresAt ?? null,
        createdBy: userId,
      });
      await audit({
        action: 'api_key.created',
        target: { type: 'api_key', id: created.id },
        changes: {
          name: { after: created.name },
          mode: { after: created.mode },
          scopes: { after: created.scopes },
          environment: { after: created.environment },
        },
      });
      await emitWebhook('api_key.created', {
        keyId: created.id,
        name: created.name,
        mode: created.mode,
      });
      return created;
    });
  },

  list(): Promise<Static<typeof ApiKey>[]> {
    return transaction(async () =>
      (await db.select().from(apiKey).orderBy(desc(apiKey.createdAt))).map(shape),
    );
  },

  get(keyId: string): Promise<Static<typeof ApiKey>> {
    return transaction(async () => shape(await keyRow(keyId)));
  },

  /**
   * A new key with the same name, mode, scopes and environment, made by the caller. The old one keeps
   * working for `graceHours`, so the new one can be rolled out first.
   */
  renew(userId: string, keyId: string, graceHours = DEFAULT_GRACE_HOURS) {
    return transaction(async () => {
      const old = await keyRow(keyId);
      if (shape(old).status !== 'active') throw ApiKeyError.KEY_INACTIVE();
      const created = await insertKey({
        name: old.name,
        prefix: old.prefix,
        scopes: old.scopes,
        environment: old.environment,
        expiresAt: old.expiresAt,
        createdBy: userId,
      });
      const until = new Date(Date.now() + graceHours * 3_600_000);
      const expiresAt = old.expiresAt && old.expiresAt < until ? old.expiresAt : until;
      await db
        .update(apiKey)
        .set({ expiresAt, replacedBy: created.id })
        .where(eq(apiKey.id, old.id));
      await audit({
        action: 'api_key.renewed',
        target: { type: 'api_key', id: old.id },
        changes: {
          replacedBy: { after: created.id },
          expiresAt: { before: old.expiresAt, after: expiresAt },
        },
      });
      await emitWebhook('api_key.renewed', { keyId: old.id, replacedBy: created.id, expiresAt });
      return created;
    });
  },

  /** Refused from now on; the row stays for the audit log. */
  revoke(keyId: string): Promise<Static<typeof ApiKey>> {
    return transaction(async () => {
      const old = await keyRow(keyId);
      if (old.revokedAt) return shape(old);
      const [row] = await db
        .update(apiKey)
        .set({ revokedAt: new Date() })
        .where(eq(apiKey.id, old.id))
        .returning();
      await audit({ action: 'api_key.revoked', target: { type: 'api_key', id: old.id } });
      await emitWebhook('api_key.revoked', { keyId: old.id, name: old.name });
      return shape(row as Row);
    });
  },
};
