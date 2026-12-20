import { errors, t } from 'temenos';

/** Every event type a webhook can receive (adr/0140). */
export const EVENT_TYPES = [
  'job.succeeded',
  'job.failed',
  'template.published',
  'template.deployed',
  'credits.granted',
  'credits.low',
  'billing.payment_succeeded',
  'billing.payment_failed',
  'billing.plan_changed',
  'billing.renewal_due',
  'schedule.failed',
  'delivery.sent',
  'delivery.failed',
  'api_key.created',
  'api_key.renewed',
  'api_key.revoked',
  'audit.recorded',
] as const;

/**
 * Sent only to endpoints that name them: an endpoint for every event type does not get them
 * (`audit.recorded` is one per change, for audit streaming; adr/0188).
 */
export const OPT_IN_EVENTS: readonly string[] = ['audit.recorded'];
export type EventType = (typeof EVENT_TYPES)[number] | 'webhook.test';

const EventTypeSchema = t.Union(EVENT_TYPES.map((type) => t.Literal(type)));

export const Endpoint = t.Object({
  id: t.String(),
  url: t.String(),
  description: t.Union([t.String(), t.Null()]),
  /** Empty: every event type. */
  events: t.Array(t.String()),
  status: t.Union([t.Literal('active'), t.Literal('paused')]),
  pausedReason: t.Union([t.String(), t.Null()]),
  createdAt: t.Date(),
  updatedAt: t.Date(),
});

/** An endpoint with its signing secret, answered once: when it is made or the secret is rotated. */
export const EndpointWithSecret = t.Composite([Endpoint, t.Object({ secret: t.String() })]);

export const NewEndpoint = t.Object({
  url: t.String({ minLength: 8, maxLength: 2000 }),
  description: t.Optional(t.String({ maxLength: 200 })),
  events: t.Optional(t.Array(EventTypeSchema, { uniqueItems: true })),
});

export const EndpointPatch = t.Object({
  url: t.Optional(t.String({ minLength: 8, maxLength: 2000 })),
  description: t.Optional(t.Union([t.String({ maxLength: 200 }), t.Null()])),
  events: t.Optional(t.Array(EventTypeSchema, { uniqueItems: true })),
  /** `active` resumes a paused endpoint; `paused` stops deliveries to it. */
  status: t.Optional(t.Union([t.Literal('active'), t.Literal('paused')])),
});

export const Delivery = t.Object({
  id: t.String(),
  eventId: t.String(),
  type: t.String(),
  status: t.String(),
  attempts: t.Integer(),
  responseStatus: t.Union([t.Integer(), t.Null()]),
  lastError: t.Union([t.String(), t.Null()]),
  nextAttemptAt: t.Union([t.Date(), t.Null()]),
  createdAt: t.Date(),
  finishedAt: t.Union([t.Date(), t.Null()]),
  replayOf: t.Union([t.String(), t.Null()]),
});

export const EndpointParams = t.Object({ workspaceId: t.String(), endpointId: t.String() });
export const DeliveryParams = t.Object({
  workspaceId: t.String(),
  endpointId: t.String(),
  deliveryId: t.String(),
});

export const WebhookError = errors({
  URL_REFUSED: [
    422,
    'The URL cannot receive webhooks: it must be https and reach a public address.',
  ],
  ENDPOINT_PAUSED: [409, 'The endpoint is paused; resume it first.'],
});
