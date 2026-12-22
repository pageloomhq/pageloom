import { errors, t } from 'temenos';

export const InviteStatus = t.Union([
  t.Literal('pending'),
  t.Literal('accepted'),
  t.Literal('expired'),
  t.Literal('revoked'),
]);

export const BetaInvite = t.Object({
  id: t.String(),
  email: t.String(),
  note: t.String(),
  status: InviteStatus,
  createdAt: t.Date(),
  sentAt: t.Date(),
  expiresAt: t.Date(),
  acceptedAt: t.Union([t.Date(), t.Null()]),
});

/** `link` is answered once, when the invite is made or sent again; only its hash is kept. */
export const SentInvite = t.Object({
  invite: BetaInvite,
  link: t.String(),
  /** False when the mail provider refused it: give the person the link another way. */
  mailed: t.Boolean(),
});

export const NewInvites = t.Object({
  emails: t.Array(t.String({ format: 'email', maxLength: 320 }), { minItems: 1, maxItems: 50 }),
  note: t.Optional(t.String({ maxLength: 500 })),
});

export const InvitesMade = t.Object({
  sent: t.Array(SentInvite),
  /** Addresses left alone: they have an account, or an invite still open. */
  skipped: t.Array(
    t.Object({
      email: t.String(),
      reason: t.Union([t.Literal('has_account'), t.Literal('already_invited')]),
    }),
  ),
});

export const InviteParams = t.Object({ inviteId: t.String({ maxLength: 100 }) });
export const InviteTokenParams = t.Object({ token: t.String({ maxLength: 200 }) });

export const SignUpMode = t.Object({
  mode: t.Union([t.Literal('open'), t.Literal('invite')]),
});

export const OpenInvite = t.Object({ email: t.String(), expiresAt: t.Date() });

export const InviteError = errors({
  INVITE_NOT_FOUND: [404, 'This invite link does not work. It may have expired or been replaced.'],
  INVITE_ACCEPTED: [409, 'This invite was already used to create an account.'],
});
