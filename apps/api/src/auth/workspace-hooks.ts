import { member, organization, workspaceSettings } from '@pageloom/db';
import { APIError, createAuthMiddleware, getSessionFromCtx } from 'better-auth/api';
import { eq } from 'drizzle-orm';
import { transaction, withTenant } from 'temenos';
import { env } from '../config/env';
import { db } from '../database/db';
import { creditsService } from '../modules/credits/credits.service';

/** Every workspace gets its settings row, and its starting credits, when it is created. */
export async function createWorkspaceSettings(workspaceId: string): Promise<void> {
  await withTenant(workspaceId, () =>
    transaction(async () => {
      await db.insert(workspaceSettings).values({}).onConflictDoNothing();
    }),
  );
  if (env.STARTING_CREDITS > 0) {
    await creditsService.grant(workspaceId, env.STARTING_CREDITS, {
      source: 'start',
      note: 'Starting credits',
    });
  }
}

/** Every new user starts with a personal workspace that they own. */
export async function createPersonalWorkspace(user: { id: string; name: string }): Promise<void> {
  const workspaceId = Bun.randomUUIDv7();
  await transaction(async () => {
    await db.insert(organization).values({
      id: workspaceId,
      name: `${user.name}'s workspace`,
      slug: `w-${workspaceId}`,
    });
    await db.insert(member).values({
      id: Bun.randomUUIDv7(),
      organizationId: workspaceId,
      userId: user.id,
      role: 'owner',
    });
  });
  await createWorkspaceSettings(workspaceId);
}

/** Whether the workspace refuses members who have no two-factor authentication. */
export function requiresTwoFactor(workspaceId: string): Promise<boolean> {
  return withTenant(workspaceId, () =>
    transaction(async () => {
      const [row] = await db
        .select({ require: workspaceSettings.requireTwoFactor })
        .from(workspaceSettings)
        .where(eq(workspaceSettings.tenantId, workspaceId));
      return row?.require ?? false;
    }),
  );
}

// Better Auth's own workspace routes that change a workspace. A workspace that requires two-factor
// authentication refuses them from a member without it, as our /v1 routes do.
const CHANGES_A_WORKSPACE = new Set([
  '/organization/update',
  '/organization/delete',
  '/organization/invite-member',
  '/organization/cancel-invitation',
  '/organization/remove-member',
  '/organization/update-member-role',
  '/organization/leave',
]);

export const guardWorkspaceAuthRoute = createAuthMiddleware(async (ctx) => {
  if (!CHANGES_A_WORKSPACE.has(ctx.path)) return;
  const session = await getSessionFromCtx(ctx);
  if (!session) return; // Better Auth answers 401 itself
  const body = (ctx.body ?? {}) as { organizationId?: unknown };
  const workspaceId =
    typeof body.organizationId === 'string'
      ? body.organizationId
      : (session.session as { activeOrganizationId?: string | null }).activeOrganizationId;
  if (!workspaceId) return;
  const user = session.user as { twoFactorEnabled?: boolean | null };
  if (!user.twoFactorEnabled && (await requiresTwoFactor(workspaceId))) {
    throw new APIError('FORBIDDEN', {
      code: 'TWO_FACTOR_REQUIRED',
      message: 'This workspace requires two-factor authentication.',
    });
  }
});
