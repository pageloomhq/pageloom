import { routes, t } from 'temenos';
import { notEmbedded, workspaceAccess } from '../../common/guards/workspace-access';
import { CreditsError } from '../credits/credits.schema';
import {
  ApiKey,
  ApiKeyError,
  ApiKeyParams,
  ApiKeyWithSecret,
  CurrentKey,
  NewApiKey,
  RenewApiKey,
} from './api-keys.schema';
import { apiKeysService } from './api-keys.service';

// Owners and admins manage keys, from a browser session only: no key can make or change keys.
const manage = workspaceAccess({ workspace: ['update'] });
const params = t.Object({ workspaceId: t.String() });

export const apiKeysRoutes = routes('/v1/workspaces/:workspaceId/api-keys', {
  tag: 'API keys',
  errors: { ...ApiKeyError, ...CreditsError },
})
  .post('/', ({ body, user }) => apiKeysService.create(user.id, body), {
    params,
    body: NewApiKey,
    guard: manage,
    response: ApiKeyWithSecret,
    detail: {
      description:
        'Makes a key: `sk_live_…` (billed; paid plans) or `sk_test_…` (free, watermarked). The key is in this answer only. Send it as `Authorization: Bearer <key>` or `X-API-Key`.',
    },
  })
  .get('/', () => apiKeysService.list(), { params, guard: manage, response: t.Array(ApiKey) })
  .get('/:keyId', ({ params }) => apiKeysService.get(params.keyId), {
    params: ApiKeyParams,
    guard: manage,
    response: ApiKey,
  })
  .post(
    '/:keyId/renew',
    ({ params, body, user }) => apiKeysService.renew(user.id, params.keyId, body.graceHours),
    {
      params: ApiKeyParams,
      body: RenewApiKey,
      guard: manage,
      response: ApiKeyWithSecret,
      detail: {
        description:
          'A new key with the same settings, in this answer only. The old key keeps working for `graceHours` (default 24).',
      },
    },
  )
  .delete('/:keyId', ({ params }) => apiKeysService.revoke(params.keyId), {
    params: ApiKeyParams,
    guard: manage,
    response: ApiKey,
    detail: { description: 'Revokes the key at once; it stays listed as revoked.' },
  });

/** Who a key is: for integrations that need to test a connection and find the workspace. */
export const currentKeyRoutes = routes('/v1/key', { tag: 'API keys', errors: ApiKeyError }).get(
  '/',
  () => apiKeysService.current(),
  {
    response: CurrentKey,
    guard: notEmbedded,
    detail: {
      description:
        'The API key this request carries: its workspace, scopes and whether it is a test key. Integrations call it to test a connection.',
    },
  },
);
