import { t } from 'temenos';

export const AuditEvent = t.Object({
  id: t.String(),
  seq: t.Integer(),
  action: t.String(),
  actorId: t.Union([t.String(), t.Null()]),
  actorType: t.String(),
  targetType: t.String(),
  targetId: t.Union([t.String(), t.Null()]),
  changes: t.Union([t.Record(t.String(), t.Unknown()), t.Null()]),
  ip: t.Union([t.String(), t.Null()]),
  requestId: t.Union([t.String(), t.Null()]),
  createdAt: t.Date(),
  prevHash: t.String(),
  hash: t.String(),
});

export const AuditQuery = t.Object({
  action: t.Optional(t.String({ maxLength: 100 })),
  actorId: t.Optional(t.String({ maxLength: 100 })),
  targetType: t.Optional(t.String({ maxLength: 50 })),
  targetId: t.Optional(t.String({ maxLength: 100 })),
  from: t.Optional(t.Date()),
  to: t.Optional(t.Date()),
  /** Events before this `seq` (the `next` of the previous page). */
  before: t.Optional(t.Numeric({ minimum: 1 })),
  limit: t.Optional(t.Numeric({ minimum: 1, maximum: 100 })),
});

export const AuditPage = t.Object({
  events: t.Array(AuditEvent),
  /** Pass as `before` for the next page; null on the last. */
  next: t.Union([t.Integer(), t.Null()]),
});

export const Verification = t.Object({
  /** True when every event's hash matches and each chains to the one before. */
  ok: t.Boolean(),
  events: t.Integer(),
  /** The first event that does not match, if any. */
  brokenAt: t.Union([t.Integer(), t.Null()]),
  lastHash: t.String(),
});
