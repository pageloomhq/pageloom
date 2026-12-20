import { createAccessControl } from 'better-auth/plugins/access';
import { adminAc, defaultStatements, ownerAc } from 'better-auth/plugins/organization/access';

// Workspace roles (adr/0133). Better Auth checks its own statements (organization, member,
// invitation) on its /api/auth/organization routes; our routes check `workspace` and `content`.
export const statements = {
  ...defaultStatements,
  /** Workspace settings such as `requireTwoFactor`. */
  workspace: ['update'],
  /** Templates, assets and generation (3.2 onwards); `release` deploys to production and rolls back. */
  content: ['write', 'release'],
  /** The audit log (3.6): owners and admins read and export it. */
  audit: ['read'],
  /** Plans, payments and the billing country (5.1): owners and admins. */
  billing: ['manage'],
} as const;

export const ac = createAccessControl(statements);

export const roles = {
  /** Everything, including deleting the workspace. */
  owner: ac.newRole({
    ...ownerAc.statements,
    workspace: ['update'],
    content: ['write', 'release'],
    audit: ['read'],
    billing: ['manage'],
  }),
  /** Members, invitations and settings. */
  admin: ac.newRole({
    ...adminAc.statements,
    workspace: ['update'],
    content: ['write', 'release'],
    audit: ['read'],
    billing: ['manage'],
  }),
  /** Templates, assets and generation, and staging; not production. */
  editor: ac.newRole({ content: ['write'] }),
  /** Read only. */
  viewer: ac.newRole({}),
};

export type WorkspaceRole = keyof typeof roles;
export const WORKSPACE_ROLES = Object.keys(roles) as WorkspaceRole[];

type Permission = { [K in keyof typeof statements]?: (typeof statements)[K][number][] };

/** Whether a member with `role` may do `permission`. Unknown roles may do nothing. */
export function allows(role: string, permission: Permission): boolean {
  if (!(role in roles)) return false;
  return roles[role as WorkspaceRole].authorize(permission as never).success;
}
