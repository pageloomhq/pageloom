import { member, organization, user as users, workspaceSettings } from '@pageloom/db';
import { and, asc, eq } from 'drizzle-orm';
import {
  type AuthUser,
  ConflictException,
  NotFoundException,
  type Static,
  transaction,
} from 'temenos';
import { audit, diff } from '../../common/audit';
import { db } from '../../database/db';
import type {
  Workspace,
  WorkspaceDetail,
  WorkspaceMember,
  WorkspaceSettings,
  WorkspaceSettingsPatch,
} from './workspaces.schema';

type Settings = Static<typeof WorkspaceSettings>;

// Settings rows are workspace-owned: row-level security shows them only inside the workspace's
// `transaction()`. The routes reach this module only after `workspaceAccess()` checked membership.
async function readSettings(workspaceId: string): Promise<Settings> {
  const [row] = await db
    .select({
      requireTwoFactor: workspaceSettings.requireTwoFactor,
      pdfExpiryDays: workspaceSettings.pdfExpiryDays,
      creditsLowAt: workspaceSettings.creditsLowAt,
      archiveDays: workspaceSettings.archiveDays,
    })
    .from(workspaceSettings)
    .where(eq(workspaceSettings.tenantId, workspaceId));
  if (!row) throw new NotFoundException('Workspace not found');
  return row;
}

export const workspacesService = {
  /** The workspaces the user is a member of. */
  async listMine(userId: string): Promise<Static<typeof Workspace>[]> {
    return db
      .select({
        id: organization.id,
        name: organization.name,
        slug: organization.slug,
        role: member.role,
      })
      .from(member)
      .innerJoin(organization, eq(organization.id, member.organizationId))
      .where(eq(member.userId, userId))
      .orderBy(asc(organization.createdAt));
  },

  async get(workspaceId: string, userId: string): Promise<Static<typeof WorkspaceDetail>> {
    return transaction(async () => {
      const [row] = await db
        .select({
          id: organization.id,
          name: organization.name,
          slug: organization.slug,
          role: member.role,
        })
        .from(organization)
        .innerJoin(member, eq(member.organizationId, organization.id))
        .where(and(eq(organization.id, workspaceId), eq(member.userId, userId)));
      if (!row) throw new NotFoundException('Workspace not found');
      return { ...row, settings: await readSettings(workspaceId) };
    });
  },

  async updateSettings(
    workspaceId: string,
    user: AuthUser,
    patch: Static<typeof WorkspaceSettingsPatch>,
  ): Promise<Settings> {
    if (patch.requireTwoFactor && !user.twoFactorEnabled) {
      // Turning it on without it would lock the caller out of their own workspace.
      throw new ConflictException('Turn on two-factor authentication for yourself first.', {
        code: 'TWO_FACTOR_NOT_ENABLED',
      });
    }
    return transaction(async () => {
      const changes: Partial<Settings> = {};
      if (patch.requireTwoFactor !== undefined) changes.requireTwoFactor = patch.requireTwoFactor;
      if (patch.pdfExpiryDays !== undefined) changes.pdfExpiryDays = patch.pdfExpiryDays;
      if (patch.creditsLowAt !== undefined) changes.creditsLowAt = patch.creditsLowAt;
      if (patch.archiveDays !== undefined) changes.archiveDays = patch.archiveDays;
      if (Object.keys(changes).length > 0) {
        const before = await readSettings(workspaceId);
        await db
          .update(workspaceSettings)
          .set({ ...changes, updatedAt: new Date() })
          .where(eq(workspaceSettings.tenantId, workspaceId));
        const after = await readSettings(workspaceId);
        await audit({
          action: 'workspace.settings_changed',
          target: { type: 'workspace', id: workspaceId },
          changes: diff(before, after, [
            'requireTwoFactor',
            'pdfExpiryDays',
            'creditsLowAt',
            'archiveDays',
          ]),
        });
        return after;
      }
      return readSettings(workspaceId);
    });
  },

  async members(workspaceId: string): Promise<Static<typeof WorkspaceMember>[]> {
    return db
      .select({
        id: member.id,
        userId: member.userId,
        name: users.name,
        email: users.email,
        role: member.role,
      })
      .from(member)
      .innerJoin(users, eq(users.id, member.userId))
      .where(eq(member.organizationId, workspaceId))
      .orderBy(asc(member.createdAt));
  },
};
