import { errors, t } from 'temenos';

/** Targets one job or schedule may deliver to. */
export const MOST_TARGETS = 5;
/** Addresses one email target may have. */
export const MOST_RECIPIENTS = 10;

const name = t.String({ minLength: 1, maxLength: 100 });
const Address = t.String({ format: 'email', maxLength: 320 });

export const EmailSettings = t.Object({
  kind: t.Literal('email'),
  to: t.Array(Address, { minItems: 1, maxItems: MOST_RECIPIENTS }),
  /** May hold `{file}`, `{template}` and `{date}`. */
  subject: t.Optional(t.String({ minLength: 1, maxLength: 200 })),
  /** A short note above the link; plain text, may hold the same words. */
  message: t.Optional(t.String({ maxLength: 2000 })),
  /** Where replies go: the workspace's own address. */
  replyTo: t.Optional(t.Union([Address, t.Null()])),
});

export const S3Settings = t.Object({
  kind: t.Literal('s3'),
  /** https origin of the store, such as `https://s3.eu-central-1.amazonaws.com`. */
  endpoint: t.String({ minLength: 8, maxLength: 300 }),
  region: t.String({ minLength: 1, maxLength: 50, pattern: '^[a-z0-9-]+$' }),
  bucket: t.String({ minLength: 3, maxLength: 63, pattern: '^[a-z0-9][a-z0-9.-]+[a-z0-9]$' }),
  /** Key prefix, such as `invoices/{date}/`. */
  prefix: t.Optional(t.String({ maxLength: 500 })),
  accessKeyId: t.String({ minLength: 1, maxLength: 200 }),
  /** Kept encrypted and never shown again. */
  secretAccessKey: t.String({ minLength: 1, maxLength: 200 }),
  /** `https://endpoint/bucket/key` (MinIO, many others) instead of `https://bucket.endpoint/key`. */
  pathStyle: t.Optional(t.Boolean()),
});

export const NewTarget = t.Object({
  name,
  settings: t.Union([EmailSettings, S3Settings]),
  enabled: t.Optional(t.Boolean()),
});

/** Changes; `settings` replaces all of them (an S3 secret left out keeps the old one). */
export const TargetChanges = t.Partial(
  t.Object({
    name,
    settings: t.Union([
      EmailSettings,
      t.Composite([
        t.Omit(S3Settings, ['secretAccessKey']),
        t.Partial(t.Pick(S3Settings, ['secretAccessKey'])),
      ]),
    ]),
    enabled: t.Boolean(),
  }),
);

export const Target = t.Object({
  id: t.String(),
  name: t.String(),
  kind: t.Union([t.Literal('email'), t.Literal('s3')]),
  /** The settings, without the secret. */
  settings: t.Record(t.String(), t.Unknown()),
  enabled: t.Boolean(),
  lastError: t.Union([t.Object({ code: t.String(), message: t.String() }), t.Null()]),
  lastUsedAt: t.Union([t.Date(), t.Null()]),
  createdAt: t.Date(),
});

export const Delivery = t.Object({
  id: t.String(),
  jobId: t.String(),
  targetId: t.Union([t.String(), t.Null()]),
  targetName: t.String(),
  kind: t.String(),
  status: t.Union([t.Literal('queued'), t.Literal('sent'), t.Literal('failed')]),
  attempts: t.Integer(),
  detail: t.Union([t.Record(t.String(), t.Unknown()), t.Null()]),
  error: t.Union([t.Object({ code: t.String(), message: t.String() }), t.Null()]),
  sentAt: t.Union([t.Date(), t.Null()]),
  createdAt: t.Date(),
});

export const TestResult = t.Object({
  ok: t.Boolean(),
  /** What was sent: the test object's key, or the addresses mailed. */
  detail: t.Union([t.Record(t.String(), t.Unknown()), t.Null()]),
  error: t.Union([t.Object({ code: t.String(), message: t.String() }), t.Null()]),
});

export const TargetParams = t.Object({ workspaceId: t.String(), targetId: t.String() });

export const DeliveryError = errors({
  TARGET_INVALID: [400, 'The delivery target is not valid.'],
  TARGET_NOT_FOUND: [404, 'Delivery target not found.'],
  LINK_EXPIRED: [410, 'This link has expired: the file was deleted.'],
  LINK_INVALID: [404, 'Link not found.'],
});
