import { invitation, member, organization, workspaceSettings } from '@pageloom/db';
import { APIError, createAuthMiddleware, getSessionFromCtx } from 'better-auth/api';
import { eq } from 'drizzle-orm';
import { transaction, withTenant } from 'temenos';
import { audit } from '../common/audit';
import { env } from '../config/env';
import { db } from '../database/db';
import { creditsService } from '../modules/credits/credits.service';
import { auditSsoRoute, guardSsoRoute } from './sso-hooks';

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

async function workspaceOfInvitation(id: unknown): Promise<string | null> {
  if (typeof id !== 'string') return null;
  const [row] = await db
    .select({ workspaceId: invitation.organizationId })
    .from(invitation)
    .where(eq(invitation.id, id));
  return row?.workspaceId ?? null;
}

export const guardWorkspaceAuthRoute = createAuthMiddleware(async (ctx) => {
  // SSO provider changes (adr/0195) say their workspace themselves.
  const ssoWorkspace = ctx.path.startsWith('/sso/') ? await guardSsoRoute(ctx) : null;
  if (!ssoWorkspace && !CHANGES_A_WORKSPACE.has(ctx.path)) return;
  const session = await getSessionFromCtx(ctx);
  if (!session) return; // Better Auth answers 401 itself
  const body = (ctx.body ?? {}) as { organizationId?: unknown; invitationId?: unknown };
  const workspaceId =
    ssoWorkspace ??
    // Names only the invitation, whose workspace need not be the active one.
    (ctx.path === '/organization/cancel-invitation'
      ? await workspaceOfInvitation(body.invitationId)
      : null) ??
    (typeof body.organizationId === 'string'
      ? body.organizationId
      : (session.session as { activeOrganizationId?: string | null }).activeOrganizationId);
  if (!workspaceId) return;
  const user = session.user as { twoFactorEnabled?: boolean | null };
  if (!user.twoFactorEnabled && (await requiresTwoFactor(workspaceId))) {
    throw new APIError('FORBIDDEN', {
      code: 'TWO_FACTOR_REQUIRED',
      message: 'This workspace requires two-factor authentication.',
    });
  }
});

type Named = { id: string; [key: string]: unknown };

/** Audit events for Better Auth's workspace changes (adr/0139); emails are kept, nothing secret. */
export const auditWorkspaceHooks = {
  afterCreateInvitation: async ({
    invitation,
    inviter,
    organization,
  }: {
    invitation: Named;
    inviter: Named;
    organization: Named;
  }) =>
    audit(
      {
        action: 'invitation.created',
        target: { type: 'invitation', id: invitation.id },
        changes: { email: { after: invitation.email }, role: { after: invitation.role } },
        actor: { id: inviter.id, type: 'user' },
      },
      organization.id,
    ),
  afterCancelInvitation: async ({
    invitation,
    cancelledBy,
    organization,
  }: {
    invitation: Named;
    cancelledBy: Named;
    organization: Named;
  }) =>
    audit(
      {
        action: 'invitation.cancelled',
        target: { type: 'invitation', id: invitation.id },
        changes: { email: { before: invitation.email } },
        actor: { id: cancelledBy.id, type: 'user' },
      },
      organization.id,
    ),
  afterAcceptInvitation: async ({
    member,
    user,
    organization,
  }: {
    member: Named;
    user: Named;
    organization: Named;
  }) =>
    audit(
      {
        action: 'member.joined',
        target: { type: 'member', id: member.id },
        changes: { user: { after: user.id }, role: { after: member.role } },
        actor: { id: user.id, type: 'user' },
      },
      organization.id,
    ),
  afterUpdateMemberRole: async ({
    member,
    previousRole,
    organization,
  }: {
    member: Named;
    previousRole: string;
    organization: Named;
  }) =>
    audit(
      {
        action: 'member.role_changed',
        target: { type: 'member', id: member.id },
        changes: { role: { before: previousRole, after: member.role } },
      },
      organization.id,
    ),
  afterRemoveMember: async ({ member, organization }: { member: Named; organization: Named }) =>
    audit(
      {
        action: 'member.removed',
        target: { type: 'member', id: member.id },
        changes: { user: { before: member.userId }, role: { before: member.role } },
      },
      organization.id,
    ),
  afterUpdateOrganization: async ({ organization }: { organization: Named | null }) => {
    if (!organization) return;
    await audit(
      {
        action: 'workspace.updated',
        target: { type: 'workspace', id: organization.id },
        changes: { name: { after: organization.name } },
      },
      organization.id,
    );
  },
};

/** Two-factor changes are security events in every workspace of the user. */
export const auditSecurityRoute = createAuthMiddleware(async (ctx) => {
  if (ctx.path.startsWith('/sso/')) return auditSsoRoute(ctx);
  const action =
    ctx.path === '/two-factor/enable'
      ? 'member.two_factor_enabled'
      : ctx.path === '/two-factor/disable'
        ? 'member.two_factor_disabled'
        : null;
  if (!action) return;
  const session = ctx.context.newSession ?? (await getSessionFromCtx(ctx));
  if (!session) return;
  const memberships = await db
    .select({ id: member.id, workspaceId: member.organizationId })
    .from(member)
    .where(eq(member.userId, session.user.id));
  for (const m of memberships) {
    await audit(
      {
        action,
        target: { type: 'member', id: m.id },
        actor: { id: session.user.id, type: 'user' },
      },
      m.workspaceId,
    );
  }
});
