// Invite-only sign-up for the private beta (adr/0234). The rule sits on creating a user, not on one
// route, so a way to sign up added later is closed until it is allowed here.
import { APIError } from 'better-auth/api';
import { invitesService, signUpRule } from '../modules/invites/invites.service';

/** Carries the invite link's token on the sign-up request. */
export const INVITE_HEADER = 'x-pageloom-invite';

/** Better Auth's context, as much of it as the gate reads; null when the server itself makes a user. */
type Context = { path?: string; headers?: Headers | undefined } | null;

/**
 * Staff make users directly, and a workspace's verified identity provider vouches for its own people
 * (adr/0195); everyone else needs an open invite for their address.
 */
export async function requireInvite(user: { email: string }, ctx: Context): Promise<void> {
  if (signUpRule.mode === 'open') return;
  const path = ctx?.path ?? '';
  if (path === '/admin/create-user' || path.startsWith('/sso/')) return;
  if (await invitesService.allows(ctx?.headers?.get(INVITE_HEADER) ?? null, user.email)) return;
  throw new APIError('FORBIDDEN', {
    code: 'INVITE_REQUIRED',
    message: 'Pageloom is in private beta: use the link in your invitation, with the same email.',
  });
}
