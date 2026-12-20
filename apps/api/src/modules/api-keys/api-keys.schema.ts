import { errors, t } from 'temenos';
import { SCOPES } from '../../common/api-key';
import { Environment } from '../templates/templates.schema';

const ScopeSchema = t.Union(SCOPES.map((scope) => t.Literal(scope)));

export const ApiKey = t.Object({
  id: t.String(),
  name: t.String(),
  /** `live` keys are billed; `test` keys are free and watermark every PDF. */
  mode: t.Union([t.Literal('live'), t.Literal('test')]),
  /** The start and the last 4 characters, such as `sk_live_…a1b2`. */
  preview: t.String(),
  scopes: t.Array(t.String()),
  environment: t.Union([Environment, t.Null()]),
  createdBy: t.Union([t.String(), t.Null()]),
  createdAt: t.Date(),
  expiresAt: t.Union([t.Date(), t.Null()]),
  revokedAt: t.Union([t.Date(), t.Null()]),
  replacedBy: t.Union([t.String(), t.Null()]),
  lastUsedAt: t.Union([t.Date(), t.Null()]),
  /** `active`, `expired` or `revoked`. */
  status: t.Union([t.Literal('active'), t.Literal('expired'), t.Literal('revoked')]),
});

/** A key with its secret, answered once: when it is made or renewed. */
export const ApiKeyWithSecret = t.Composite([ApiKey, t.Object({ key: t.String() })]);

export const NewApiKey = t.Object({
  name: t.String({ minLength: 1, maxLength: 100 }),
  mode: t.Union([t.Literal('live'), t.Literal('test')]),
  /** Default `["read", "generate"]`. */
  scopes: t.Optional(t.Array(ScopeSchema, { uniqueItems: true, minItems: 1 })),
  /** Pin the key to one environment: its generations always use it. */
  environment: t.Optional(Environment),
  /** After this the key is refused. */
  expiresAt: t.Optional(t.Date()),
});

export const RenewApiKey = t.Object({
  /** How long the old key keeps working, in hours (default 24, at most 7 days; 0 ends it now). */
  graceHours: t.Optional(t.Integer({ minimum: 0, maximum: 168 })),
});

export const ApiKeyParams = t.Object({ workspaceId: t.String(), keyId: t.String() });

export const CurrentKey = t.Object({
  keyId: t.String(),
  name: t.String(),
  workspaceId: t.String(),
  workspaceName: t.String(),
  scopes: t.Array(t.String()),
  /** `sk_test_`: free, every page marked TEST. */
  test: t.Boolean(),
});

export const ApiKeyError = errors({
  NOT_A_KEY: [404, 'This request carries no API key; send one as Authorization: Bearer <key>.'],
  KEY_INACTIVE: [409, 'The key is revoked or expired.'],
  TOO_MANY_KEYS: [409, 'The workspace has as many active keys as it may have.'],
});
