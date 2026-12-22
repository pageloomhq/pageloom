import { sso } from '@better-auth/sso';
import { useSecretCodec } from '@pageloom/db';
import { betterAuth } from 'better-auth';
import { drizzleAdapter } from 'better-auth/adapters/drizzle';
import { admin, openAPI, organization, twoFactor } from 'better-auth/plugins';
import { decrypt, encrypt } from 'temenos/crypto';
import { scopeSsoFetches } from '../common/sso-fetch';
import { env } from '../config/env';
import { db } from '../database/db';
import * as schema from '../database/schema';
import { invitesService } from '../modules/invites/invites.service';
import { ac, roles } from './access';
import { requireInvite } from './invite-gate';
import { mailInvitation, mailVerification } from './letters';
import { CLIENT_IP_HEADER, passClientIp, rateLimitStorage } from './rate-limit';
import { ssoMemberJoined } from './sso-hooks';
import {
  auditSecurityRoute,
  auditWorkspaceHooks,
  createPersonalWorkspace,
  createWorkspaceSettings,
  guardWorkspaceAuthRoute,
} from './workspace-hooks';

// SSO settings hold client secrets and keys: sealed at rest with the app's encryption key.
useSecretCodec({ seal: encrypt, open: decrypt });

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

const ssoTrustedOrigins = env.SSO_TRUSTED_ORIGINS.split(',')
  .map((origin) => origin.trim())
  .filter(Boolean);

// Better Auth, configured the way its own documentation describes. app.ts hands it to temenos.
export const auth = betterAuth({
  appName: 'Pageloom',
  database: drizzleAdapter(db, { provider: 'pg', schema }),
  secret: env.BETTER_AUTH_SECRET,
  baseURL: env.BETTER_AUTH_URL,
  emailAndPassword: { enabled: true },
  // Asked for when it is needed: joining a workspace wants a proven address (adr/0237).
  emailVerification: { sendVerificationEmail: mailVerification },
  // Internal identity providers SSO may reach (adr/0195); the studio's own origin is always trusted.
  trustedOrigins: ssoTrustedOrigins,
  // UUIDv7 ids everywhere: time-ordered, and valid temenos tenant ids for workspaces.
  advanced: {
    database: { generateId: () => Bun.randomUUIDv7() },
    // Set from temenos's view of the client (TRUST_PROXY), never the client's own headers.
    ipAddress: { ipAddressHeaders: [CLIENT_IP_HEADER] },
  },
  // Better Auth's limits on sign-in, sign-up and codes, shared across instances (auth/rate-limit.ts).
  rateLimit: { customStorage: rateLimitStorage },
  databaseHooks: {
    user: {
      create: {
        before: (user, ctx) => requireInvite(user, ctx),
        after: async (user) => {
          await createPersonalWorkspace(user);
          await invitesService.accept(user);
        },
      },
    },
  },
  hooks: { before: guardWorkspaceAuthRoute, after: auditSecurityRoute },
  plugins: [
    organization({
      ac,
      roles,
      creatorRole: 'owner',
      teams: { enabled: false },
      sendInvitationEmail: mailInvitation,
      organizationHooks: {
        afterCreateOrganization: async ({ organization }) =>
          createWorkspaceSettings(organization.id),
        ...auditWorkspaceHooks,
      },
    }),
    twoFactor({ issuer: 'Pageloom' }),
    // Platform roles on `user.role`: 'member' for everyone, 'admin' set in the database.
    admin({ defaultRole: 'member', adminRoles: ['admin'] }),
    // Workspace identity providers (adr/0195): only owners and admins register them, a domain
    // must be verified before anyone signs in, and people who sign in join as viewers.
    sso({
      domainVerification: { enabled: true, tokenPrefix: 'pageloom-sso' },
      organizationProvisioning: {
        // Our roles are owner/admin/editor/viewer; the plugin's type only knows member/admin.
        getRole: async ({ user, provider }) => {
          await ssoMemberJoined(user.id, provider);
          return 'viewer' as 'member';
        },
      },
      providersLimit: 10,
    }),
    // Lists Better Auth's routes in the app's /docs.
    openAPI({ disableDefaultReference: true }),
  ],
});

// The SSO plugin's requests to identity providers go through the SSRF-safe fetcher (adr/0198).
scopeSsoFetches(auth, ssoTrustedOrigins);
passClientIp(auth);
