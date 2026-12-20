import { member } from '@pageloom/db';
import { apiKeyOf } from '@temenosjs/api-keys';
import { and, eq } from 'drizzle-orm';
import {
  ForbiddenException,
  type GuardContext,
  NotFoundException,
  type RouteGuard,
  UnauthorizedException,
} from 'temenos';
import { allows, type statements } from '../../auth/access';
import { requiresTwoFactor } from '../../auth/workspace-hooks';
import { db } from '../../database/db';
import type { Scope } from '../api-key';

type Permission = { [K in keyof typeof statements]?: (typeof statements)[K][number][] };

/**
 * The guard on every `/v1/workspaces/:workspaceId` route (adr/0133). It answers 404 to anyone who is
 * not a member, so a workspace's existence is never revealed; 403 TWO_FACTOR_REQUIRED when the
 * workspace requires two-factor authentication and the user has none; and 403 when the member's role
 * does not allow `permission`.
 *
 * It is a temenos `guard`, so it runs before the body is validated: a stranger gets 404, never a 400
 * that would show the route exists for them.
 *
 * An API key (adr/0141) acts for the member who made it, so their role still applies, and it also
 * needs the route's `key` scope: `read` by default for a route with no `permission`. A route with a
 * `permission` and no `key` scope is closed to keys (403 MISSING_SCOPE). temenos has already refused
 * a key of another workspace (403 TENANT_MISMATCH). `key: false` closes a route with no `permission`
 * to keys too: what only people do, such as commenting.
 *
 * Use it on a route:  .get('/', handler, { guard: workspaceAccess({ workspace: ['update'] }) })
 */
export function workspaceAccess(
  permission?: Permission,
  options: { key?: Scope | false } = {},
): RouteGuard {
  const scope =
    options.key === false ? undefined : (options.key ?? (permission ? undefined : 'read'));
  return async function workspaceAccessGuard({ user, tenant: workspaceId }: GuardContext) {
    if (!user) throw new UnauthorizedException();
    if (!workspaceId) throw new NotFoundException('Workspace not found');
    const key = apiKeyOf(user);
    if (key && (scope === undefined || !key.scopes.includes(scope))) {
      throw new ForbiddenException(
        scope ? `This API key lacks the scope ${scope}.` : 'API keys cannot do this.',
        { code: 'MISSING_SCOPE', ...(scope && { details: { scope } }) },
      );
    }
    const role = await memberRole(workspaceId, user.id);
    if (role === null) throw new NotFoundException('Workspace not found');
    // Two-factor protects sign-in; a key is its own credential.
    if (!key && !user.twoFactorEnabled && (await requiresTwoFactor(workspaceId))) {
      throw new ForbiddenException('This workspace requires two-factor authentication.', {
        code: 'TWO_FACTOR_REQUIRED',
      });
    }
    if (permission && !allows(role, permission)) {
      throw new ForbiddenException('Your role in this workspace does not allow this.');
    }
  };
}

/** The user's role in the workspace, or `null` when they are not a member. */
export async function memberRole(workspaceId: string, userId: string): Promise<string | null> {
  const [row] = await db
    .select({ role: member.role })
    .from(member)
    .where(and(eq(member.organizationId, workspaceId), eq(member.userId, userId)));
  return row?.role ?? null;
}
