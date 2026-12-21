// Rules and audit events around @better-auth/sso's routes (adr/0195). The plugin checks that only a
// workspace's owners and admins manage its providers; these add what Pageloom needs on top: every
// provider belongs to a workspace, the plan includes SSO, two-factor rules apply, and changes are
// audited.
import { ssoProvider } from '@pageloom/db';
import { APIError, getSessionFromCtx } from 'better-auth/api';
import { eq } from 'drizzle-orm';
import { audit } from '../common/audit';
import { can } from '../common/entitlements';
import { db } from '../database/db';

/** Better Auth's context, as much of it as these hooks read. */
interface HookContext {
  path: string;
  body?: unknown;
  request?: Request | undefined;
  context: { returned?: unknown };
  json?: (value: unknown) => unknown;
}

/** Settings fields that are secrets: the register route echoes them back; the answer leaves them out. */
const SECRET_FIELDS = [
  'clientSecret',
  'privateKey',
  'privateKeyPass',
  'encPrivateKey',
  'encPrivateKeyPass',
];

function withoutSecrets(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(withoutSecrets);
  if (!value || typeof value !== 'object') return value;
  return Object.fromEntries(
    Object.entries(value)
      .filter(([key]) => !SECRET_FIELDS.includes(key))
      .map(([key, inner]) => [key, withoutSecrets(inner)]),
  );
}

const BY_PROVIDER = new Set([
  '/sso/update-provider',
  '/sso/delete-provider',
  '/sso/request-domain-verification',
  '/sso/verify-domain',
]);

const ACTIONS: Record<string, string> = {
  '/sso/register': 'sso.provider_registered',
  '/sso/update-provider': 'sso.provider_updated',
  '/sso/delete-provider': 'sso.provider_deleted',
  '/sso/verify-domain': 'sso.domain_verified',
};

/** The workspace of a provider, found before the route runs (a deleted one is gone after). */
const workspaceOfRequest = new WeakMap<Request, { workspaceId: string; providerId: string }>();

async function workspaceOfProvider(providerId: string): Promise<string | null> {
  const [row] = await db
    .select({ workspaceId: ssoProvider.organizationId })
    .from(ssoProvider)
    .where(eq(ssoProvider.providerId, providerId));
  return row?.workspaceId ?? null;
}

/**
 * Runs before an SSO route: answers the workspace it changes (for the two-factor rule), or null
 * when the route is not one that manages providers.
 */
export async function guardSsoRoute(ctx: HookContext): Promise<string | null> {
  const body = (ctx.body ?? {}) as { organizationId?: unknown; providerId?: unknown };
  if (ctx.path === '/sso/register') {
    if (typeof body.organizationId !== 'string') {
      throw new APIError('UNPROCESSABLE_ENTITY', {
        code: 'SSO_WORKSPACE_REQUIRED',
        message: 'An identity provider belongs to a workspace: give organizationId.',
      });
    }
    // Members only (the plugin then checks owner or admin); others learn nothing about the plan.
    const session = await getSessionFromCtx(ctx as never);
    if (session && !(await can(body.organizationId, 'sso'))) {
      throw new APIError('FORBIDDEN', {
        code: 'PLAN_REQUIRED',
        message: 'Single sign-on is part of the Business and Enterprise plans.',
      });
    }
    return body.organizationId;
  }
  if (BY_PROVIDER.has(ctx.path) && typeof body.providerId === 'string') {
    const workspaceId = await workspaceOfProvider(body.providerId);
    if (workspaceId && ctx.request)
      workspaceOfRequest.set(ctx.request, { workspaceId, providerId: body.providerId });
    return workspaceId;
  }
  return null;
}

/** Runs after an SSO route: audits a provider change that succeeded, and answers without secrets. */
export async function auditSsoRoute(ctx: HookContext): Promise<unknown> {
  const action = ACTIONS[ctx.path];
  if (!action) return;
  const returned = ctx.context.returned;
  if (returned instanceof APIError || returned instanceof Error) return;
  if (returned instanceof Response && !returned.ok) return;
  const session = await getSessionFromCtx(ctx as never);
  const actor = session ? { id: session.user.id, type: 'user' as const } : undefined;
  if (ctx.path === '/sso/register') {
    const provider = returned as { providerId?: string; organizationId?: string; domain?: string };
    if (!provider?.organizationId || !provider.providerId) return;
    await audit(
      {
        action,
        target: { type: 'sso_provider', id: provider.providerId },
        changes: { domain: { after: provider.domain } },
        ...(actor && { actor }),
      },
      provider.organizationId,
    );
    return ctx.json?.(withoutSecrets(returned));
  }
  const found = ctx.request ? workspaceOfRequest.get(ctx.request) : undefined;
  if (!found) return;
  await audit(
    {
      action,
      target: { type: 'sso_provider', id: found.providerId },
      ...(actor && { actor }),
    },
    found.workspaceId,
  );
}

/** Someone signed in through a workspace's provider and joins it (the plugin adds the member). */
export async function ssoMemberJoined(
  userId: string,
  provider: { providerId: string; organizationId?: string | null | undefined },
): Promise<void> {
  if (!provider.organizationId) return;
  await audit(
    {
      action: 'member.joined',
      target: { type: 'user', id: userId },
      changes: { role: { after: 'viewer' }, via: { after: `sso:${provider.providerId}` } },
      actor: { id: userId, type: 'user' },
    },
    provider.organizationId,
  );
}
