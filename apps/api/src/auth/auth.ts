import { betterAuth } from 'better-auth';
import { drizzleAdapter } from 'better-auth/adapters/drizzle';
import { admin, openAPI, organization, twoFactor } from 'better-auth/plugins';
import { env } from '../config/env';
import { db } from '../database/db';
import * as schema from '../database/schema';
import { ac, roles } from './access';
import {
  auditSecurityRoute,
  auditWorkspaceHooks,
  createPersonalWorkspace,
  createWorkspaceSettings,
  guardWorkspaceAuthRoute,
} from './workspace-hooks';

// Say once what a user is; `user` in every handler, `role` and `access` follow it.
declare module 'temenos' {
  interface AuthUser {
    email: string;
    name: string;
    /** Platform role (Better Auth admin plugin); workspace roles live on `member`. */
    role?: 'admin' | 'member';
    twoFactorEnabled?: boolean | null;
  }
}

// Better Auth, configured the way its own documentation describes. app.ts hands it to temenos.
export const auth = betterAuth({
  appName: 'Pageloom',
  database: drizzleAdapter(db, { provider: 'pg', schema }),
  secret: env.BETTER_AUTH_SECRET,
  baseURL: env.BETTER_AUTH_URL,
  emailAndPassword: { enabled: true },
  // UUIDv7 ids everywhere: time-ordered, and valid temenos tenant ids for workspaces.
  advanced: { database: { generateId: () => Bun.randomUUIDv7() } },
  databaseHooks: { user: { create: { after: (user) => createPersonalWorkspace(user) } } },
  hooks: { before: guardWorkspaceAuthRoute, after: auditSecurityRoute },
  plugins: [
    organization({
      ac,
      roles,
      creatorRole: 'owner',
      teams: { enabled: false },
      // Invitation emails are sent once a mail provider is added; until then the link is logged.
      organizationHooks: {
        afterCreateOrganization: async ({ organization }) =>
          createWorkspaceSettings(organization.id),
        ...auditWorkspaceHooks,
      },
    }),
    twoFactor({ issuer: 'Pageloom' }),
    // Platform roles on `user.role`: 'member' for everyone, 'admin' set in the database.
    admin({ defaultRole: 'member', adminRoles: ['admin'] }),
    // Lists Better Auth's routes in the app's /docs.
    openAPI({ disableDefaultReference: true }),
  ],
});
