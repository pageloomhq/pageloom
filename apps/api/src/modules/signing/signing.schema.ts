import { errors, t } from 'temenos';
import { Environment } from '../templates/templates.schema';

/** At most this many people sign one request. */
export const MOST_SIGNERS = 10;

const SignerStatus = t.Union([
  t.Literal('waiting'),
  t.Literal('asked'),
  t.Literal('signed'),
  t.Literal('declined'),
]);

export const RequestStatus = t.Union([
  t.Literal('pending'),
  t.Literal('completed'),
  t.Literal('declined'),
  t.Literal('canceled'),
  t.Literal('expired'),
]);

export const Signer = t.Object({
  id: t.String(),
  position: t.Integer(),
  name: t.String(),
  email: t.String(),
  /** The signature blocks' data paths this signer signs. */
  fields: t.Array(t.String()),
  status: SignerStatus,
  invitedAt: t.Union([t.Date(), t.Null()]),
  viewedAt: t.Union([t.Date(), t.Null()]),
  signedAt: t.Union([t.Date(), t.Null()]),
  declinedAt: t.Union([t.Date(), t.Null()]),
});

export const SigningRequest = t.Object({
  id: t.String(),
  templateId: t.String(),
  version: t.Integer(),
  name: t.String(),
  mode: t.Union([t.Literal('live'), t.Literal('test')]),
  order: t.Union([t.Literal('sequential'), t.Literal('parallel')]),
  status: RequestStatus,
  pages: t.Integer(),
  createdBy: t.Union([t.String(), t.Null()]),
  createdAt: t.Date(),
  expiresAt: t.Date(),
  completedAt: t.Union([t.Date(), t.Null()]),
  signers: t.Array(Signer),
});

/** A request as made: with the links of the signers asked now, shown this once. */
export const NewSigningAnswer = t.Composite([
  SigningRequest,
  t.Object({
    links: t.Array(
      t.Object({
        signerId: t.String(),
        token: t.String(),
        /** The studio page where they sign: `/s/<token>`. */
        path: t.String(),
      }),
    ),
  }),
]);

export const NewSigningRequest = t.Object({
  name: t.String({ minLength: 1, maxLength: 200 }),
  data: t.Unknown({ description: 'Data JSON the version is filled with' }),
  /** Default: what production serves. */
  environment: t.Optional(Environment),
  version: t.Optional(t.Integer({ minimum: 1 })),
  signers: t.Array(
    t.Object({
      name: t.String({ minLength: 1, maxLength: 200 }),
      email: t.String({ format: 'email', maxLength: 320 }),
      /** Data paths of the template's signature blocks that this person signs. */
      fields: t.Array(t.String({ minLength: 1, maxLength: 200 }), { minItems: 1, maxItems: 20 }),
    }),
    { minItems: 1, maxItems: MOST_SIGNERS },
  ),
  /** Default `sequential`: each is asked once the one before has signed. */
  order: t.Optional(t.Union([t.Literal('sequential'), t.Literal('parallel')])),
  /** Days the request stays open; default 30. */
  expiresInDays: t.Optional(t.Integer({ minimum: 1, maximum: 365 })),
  /** Default true: mail each signer their link when they are asked (mail is mocked for now). */
  notify: t.Optional(t.Boolean()),
});

export const SigningParams = t.Object({ workspaceId: t.String(), requestId: t.String() });
export const SigningTemplateParams = t.Object({ workspaceId: t.String(), templateId: t.String() });
export const SignerTokenParams = t.Object({ token: t.String({ minLength: 10, maxLength: 100 }) });

/** What a signer's page shows: never the data, the template or the other signers' emails. */
export const SigningPage = t.Object({
  name: t.String(),
  signer: t.Object({ name: t.String(), fields: t.Array(t.String()), status: SignerStatus }),
  status: RequestStatus,
  order: t.Union([t.Literal('sequential'), t.Literal('parallel')]),
  signers: t.Array(t.Object({ name: t.String(), status: SignerStatus })),
  /** A test request's PDFs carry a TEST mark. */
  test: t.Boolean(),
  expiresAt: t.Date(),
});

export const SignBody = t.Object({
  /** The signer's name as typed; or `strokes`. */
  typed: t.Optional(t.String({ minLength: 1, maxLength: 100 })),
  /** What they drew: strokes of x, y pairs from 0 to 1 on a pad three times as wide as tall. */
  strokes: t.Optional(
    t.Array(t.Array(t.Number({ minimum: 0, maximum: 1 }), { minItems: 4, maxItems: 2000 }), {
      minItems: 1,
      maxItems: 100,
    }),
  ),
  /** They agree to sign electronically. */
  consent: t.Literal(true),
});

export const DeclineBody = t.Object({ reason: t.Optional(t.String({ maxLength: 500 })) });

export const SigningError = errors({
  SIGNING_NOT_FOUND: [404, 'This signing link does not exist, has expired or is closed.'],
  SIGNERS_INVALID: [422, 'The signers do not match the signature fields of the template.'],
  SIGNATURE_INVALID: [400, 'Give a typed name or a drawn signature.'],
  SIGNING_CLOSED: [409, 'The request is not open for this.'],
  /** The workspace is out of credits or suspended; signers never see why. */
  SIGNING_UNAVAILABLE: [503, 'This document cannot be shown right now. Try again later.'],
});
