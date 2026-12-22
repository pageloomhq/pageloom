import { routes, t } from 'temenos';
import {
  BetaInvite,
  InviteError,
  InviteParams,
  InvitesMade,
  InviteTokenParams,
  NewInvites,
  OpenInvite,
  SentInvite,
  SignUpMode,
} from './invites.schema';
import { invitesService, signUpRule } from './invites.service';

// Platform staff only, and left out of the public reference (adr/0164).
const staff = { role: 'admin', detail: { hide: true } } as const;

export const invitesAdminRoutes = routes('/v1/admin/invites', {
  tag: 'Admin',
  errors: InviteError,
})
  .get('/', () => invitesService.list(), { ...staff, response: t.Array(BetaInvite) })
  // The answers hold links, so they are not kept for a repeated Idempotency-Key.
  .post(
    '/',
    ({ body, set }) => {
      set.status = 200;
      return invitesService.create(body.emails, body.note);
    },
    { ...staff, idempotent: false, body: NewInvites, response: InvitesMade },
  )
  .post(
    '/:inviteId/resend',
    ({ params, set }) => {
      set.status = 200;
      return invitesService.resend(params.inviteId);
    },
    { ...staff, idempotent: false, params: InviteParams, response: SentInvite },
  )
  .delete('/:inviteId', ({ params }) => invitesService.revoke(params.inviteId), {
    ...staff,
    params: InviteParams,
    response: BetaInvite,
  });

// What the sign-up page asks before anyone has an account.
export const signUpRoutes = routes('/v1/public/sign-up', {
  tag: 'Sign-up',
  public: true,
  errors: InviteError,
})
  .get('/', () => ({ mode: signUpRule.mode }), { response: SignUpMode, detail: { hide: true } })
  .get('/invites/:token', ({ params }) => invitesService.open(params.token), {
    params: InviteTokenParams,
    response: OpenInvite,
    detail: { hide: true },
  });
