// Webhooks (adr/0140): endpoints, signed deliveries through the SSRF-safe fetcher, retries for about
// three days, then the endpoint is paused. Event bodies carry ids and counts, never document data.

import { webhookDelivery, webhookEndpoint, webhookEvent } from '@pageloom/db';
import { checkUrl, SafeFetchError, safeFetch } from '@pageloom/net';
import { and, desc, eq, isNull, lt, or } from 'drizzle-orm';
import {
  cron,
  currentTenant,
  emit,
  event,
  job,
  NotFoundException,
  on,
  queue,
  type Static,
  t,
  transaction,
  withTenant,
} from 'temenos';
import { decrypt, encrypt } from 'temenos/crypto';
import { audit, diff } from '../../common/audit';
import { eachWorkspace } from '../../common/each-workspace';
import { webhookDeliveries } from '../../common/metrics';
import { env } from '../../config/env';
import { db } from '../../database/db';
import {
  type Delivery,
  type Endpoint,
  type EndpointPatch,
  type EndpointWithSecret,
  type EventType,
  type NewEndpoint,
  OPT_IN_EVENTS,
  WebhookError,
} from './webhooks.schema';

type EndpointRow = typeof webhookEndpoint.$inferSelect;

/** How long the old secret keeps signing after a rotation. */
const GRACE_MS = 24 * 60 * 60 * 1000;
/** Bytes of a receiver's answer read (and then thrown away). */
const MOST_ANSWER = 64 * 1024;

const retryDelays = (): number[] =>
  env.WEBHOOK_RETRY_SECONDS.split(',').map((s) => Math.max(0, Number(s.trim()) * 1000));

const newSecret = () =>
  `whsec_${Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString('base64url')}`;

/** The hex HMAC-SHA256 of `<timestamp>.<body>` with `secret`. */
export function sign(secret: string, timestamp: number, body: string): string {
  return new Bun.CryptoHasher('sha256', secret).update(`${timestamp}.${body}`).digest('hex');
}

const shape = (row: EndpointRow): Static<typeof Endpoint> => ({
  id: row.id,
  url: row.url,
  description: row.description,
  events: row.events,
  status: row.status as 'active' | 'paused',
  pausedReason: row.pausedReason,
  createdAt: row.createdAt,
  updatedAt: row.updatedAt,
});

async function checkedUrl(url: string): Promise<string> {
  try {
    return (await checkUrl(url, { allowPrivate: env.WEBHOOK_ALLOW_PRIVATE })).url.toString();
  } catch (error) {
    if (error instanceof SafeFetchError) {
      throw WebhookError.URL_REFUSED(error.message, { details: { reason: error.code } });
    }
    throw error;
  }
}

async function endpointRow(endpointId: string): Promise<EndpointRow> {
  const [row] = await db.select().from(webhookEndpoint).where(eq(webhookEndpoint.id, endpointId));
  if (!row) throw new NotFoundException('Webhook endpoint not found');
  return row;
}

/** Deliveries were written: queue them once the transaction has committed. */
const DeliveriesQueued = event(
  'webhooks.deliveries-queued',
  t.Object({ workspaceId: t.String(), deliveryIds: t.Array(t.String()) }),
);

/**
 * Records an event and a delivery to each active endpoint that wants it, in the caller's
 * transaction; the deliveries start after it commits. `only` sends to that endpoint alone.
 */
export async function emitWebhook(
  type: EventType,
  data: Record<string, unknown>,
  options: { only?: string } = {},
): Promise<string | null> {
  const workspaceId = currentTenant();
  if (!workspaceId) throw new Error('emitWebhook() needs a workspace');
  return transaction(async () => {
    const endpoints = await db
      .select({ id: webhookEndpoint.id, events: webhookEndpoint.events })
      .from(webhookEndpoint)
      .where(
        and(
          eq(webhookEndpoint.status, 'active'),
          ...(options.only ? [eq(webhookEndpoint.id, options.only)] : []),
        ),
      );
    const targets = endpoints.filter(
      (e) =>
        options.only ||
        (e.events.length === 0 ? !OPT_IN_EVENTS.includes(type) : e.events.includes(type)),
    );
    if (targets.length === 0) return null;
    const eventId = `evt_${Bun.randomUUIDv7().replaceAll('-', '')}`;
    await db.insert(webhookEvent).values({ id: eventId, type, data });
    const deliveryIds = targets.map(() => Bun.randomUUIDv7());
    await db.insert(webhookDelivery).values(
      targets.map((target, i) => ({
        id: deliveryIds[i] as string,
        endpointId: target.id,
        eventId,
      })),
    );
    emit(DeliveriesQueued, { workspaceId, deliveryIds });
    return eventId;
  });
}

/** One attempt of one delivery; a failure schedules the next, or gives up and pauses the endpoint. */
async function deliver({ workspaceId, deliveryId }: { workspaceId: string; deliveryId: string }) {
  await withTenant(workspaceId, async () => {
    const found = await transaction(async () => {
      const [row] = await db
        .select({ delivery: webhookDelivery, endpoint: webhookEndpoint, event: webhookEvent })
        .from(webhookDelivery)
        .innerJoin(webhookEndpoint, eq(webhookEndpoint.id, webhookDelivery.endpointId))
        .innerJoin(webhookEvent, eq(webhookEvent.id, webhookDelivery.eventId))
        .where(eq(webhookDelivery.id, deliveryId));
      return row;
    });
    // Delivery is at least once: a finished delivery is left as it is.
    if (!found || found.delivery.status !== 'pending') return;
    const { endpoint, event: sent } = found;
    if (endpoint.status !== 'active') {
      await transaction(() =>
        db
          .update(webhookDelivery)
          .set({ status: 'skipped', finishedAt: new Date(), nextAttemptAt: null })
          .where(eq(webhookDelivery.id, deliveryId)),
      );
      return;
    }
    const body = JSON.stringify({
      id: sent.id,
      type: sent.type,
      createdAt: sent.createdAt.toISOString(),
      workspaceId,
      data: sent.data,
    });
    const timestamp = Math.floor(Date.now() / 1000);
    const secrets = [decrypt(endpoint.secret)];
    if (endpoint.previousSecret && (endpoint.previousUntil ?? 0) > new Date()) {
      secrets.push(decrypt(endpoint.previousSecret));
    }
    const signature = [`t=${timestamp}`, ...secrets.map((s) => `v1=${sign(s, timestamp, body)}`)];
    let status: number | null = null;
    let error: string | null = null;
    try {
      const answer = await safeFetch(endpoint.url, {
        method: 'POST',
        body,
        headers: {
          'content-type': 'application/json',
          'user-agent': 'Pageloom-Webhooks/1',
          'pageloom-event-id': sent.id,
          'pageloom-event-type': sent.type,
          'pageloom-signature': signature.join(','),
        },
        maxBytes: MOST_ANSWER,
        allowPrivate: env.WEBHOOK_ALLOW_PRIVATE,
      });
      status = answer.status;
      if (status < 200 || status >= 300) error = `HTTP_${status}`;
    } catch (failure) {
      error = failure instanceof SafeFetchError ? failure.code : 'NETWORK';
    }
    const attempts = found.delivery.attempts + 1;
    const delays = retryDelays();
    const willRetry = delays[attempts - 1] !== undefined;
    webhookDeliveries.inc({ outcome: !error ? 'delivered' : willRetry ? 'retry' : 'failed' });
    if (!error) {
      await transaction(() =>
        db
          .update(webhookDelivery)
          .set({
            status: 'succeeded',
            attempts,
            responseStatus: status,
            lastError: null,
            nextAttemptAt: null,
            finishedAt: new Date(),
          })
          .where(eq(webhookDelivery.id, deliveryId)),
      );
      return;
    }
    const wait = delays[attempts - 1];
    if (wait !== undefined) {
      await transaction(() =>
        db
          .update(webhookDelivery)
          .set({
            attempts,
            responseStatus: status,
            lastError: error,
            nextAttemptAt: new Date(Date.now() + wait),
          })
          .where(eq(webhookDelivery.id, deliveryId)),
      );
      // A bare number is read as seconds, so the unit is spelled out.
      await queue.add(
        deliverWebhook,
        { workspaceId, deliveryId },
        { delay: `${Math.round(wait)}ms` },
      );
      return;
    }
    // Out of tries: the delivery fails and the endpoint is paused until someone resumes it.
    await transaction(async () => {
      await db
        .update(webhookDelivery)
        .set({
          status: 'failed',
          attempts,
          responseStatus: status,
          lastError: error,
          nextAttemptAt: null,
          finishedAt: new Date(),
        })
        .where(eq(webhookDelivery.id, deliveryId));
      const paused = await db
        .update(webhookEndpoint)
        .set({ status: 'paused', pausedReason: 'FAILING', updatedAt: new Date() })
        .where(and(eq(webhookEndpoint.id, endpoint.id), eq(webhookEndpoint.status, 'active')))
        .returning({ id: webhookEndpoint.id });
      if (paused.length > 0) {
        await audit({
          action: 'webhook.paused',
          target: { type: 'webhook', id: endpoint.id },
          changes: { status: { before: 'active', after: 'paused' }, reason: { after: 'FAILING' } },
          actor: { id: null, type: 'system' },
        });
      }
    });
    // Emailing the owner comes with a mail provider (adr/0140).
  });
}

/** One attempt of a delivery; its own schedule handles retries, so the queue does not retry it. */
export const deliverWebhook = job('deliver-webhook', deliver, { retry: { attempts: 1 } });

/** A pending delivery this late was lost on its way to the queue (a restart, Redis away). */
export const LOST_AFTER_MS = 5 * 60 * 1000;

/**
 * Adds the deliveries that should have been tried by now back to the queue: never started (the
 * process stopped between commit and queueing) or a retry whose delayed job is gone. Keyed by the
 * delivery and its attempt, so a sweep while one is still queued adds nothing.
 */
export async function requeueLostDeliveries(now = new Date()): Promise<number> {
  const late = new Date(now.getTime() - LOST_AFTER_MS);
  return eachWorkspace('requeue-webhook-deliveries', async (workspaceId) => {
    const lost = await transaction(() =>
      db
        .select({ id: webhookDelivery.id, attempts: webhookDelivery.attempts })
        .from(webhookDelivery)
        .where(
          and(
            eq(webhookDelivery.status, 'pending'),
            or(
              lt(webhookDelivery.nextAttemptAt, late),
              and(isNull(webhookDelivery.nextAttemptAt), lt(webhookDelivery.createdAt, late)),
            ),
          ),
        )
        .limit(1000),
    );
    for (const row of lost) {
      await queue.add(
        deliverWebhook,
        { workspaceId, deliveryId: row.id },
        { key: `webhook-sweep:${row.id}:${row.attempts}` },
      );
    }
    return lost.length;
  });
}

export const requeueDeliveriesCron = cron(
  'requeue-webhook-deliveries',
  '*/5 * * * *',
  async function requeueDeliveries() {
    await requeueLostDeliveries();
  },
);

/** Starts the deliveries an `emitWebhook` wrote, after their transaction committed. */
export const webhookListeners = on(DeliveriesQueued, async function queueDeliveries(payload) {
  for (const deliveryId of payload.deliveryIds) {
    await queue.add(deliverWebhook, { workspaceId: payload.workspaceId, deliveryId });
  }
});

async function startDelivery(workspaceId: string, deliveryId: string) {
  await queue.add(deliverWebhook, { workspaceId, deliveryId });
}

export const webhooksService = {
  async create(
    userId: string,
    body: Static<typeof NewEndpoint>,
  ): Promise<Static<typeof EndpointWithSecret>> {
    const url = await checkedUrl(body.url);
    const secret = newSecret();
    const row = await transaction(async () => {
      const [created] = await db
        .insert(webhookEndpoint)
        .values({
          id: Bun.randomUUIDv7(),
          url,
          description: body.description ?? null,
          events: body.events ?? [],
          secret: encrypt(secret),
          createdBy: userId,
        })
        .returning();
      const endpoint = created as EndpointRow;
      await audit({
        action: 'webhook.created',
        target: { type: 'webhook', id: endpoint.id },
        changes: { url: { after: url }, events: { after: endpoint.events } },
      });
      return endpoint;
    });
    return { ...shape(row), secret };
  },

  list(): Promise<Static<typeof Endpoint>[]> {
    return transaction(async () =>
      (await db.select().from(webhookEndpoint).orderBy(desc(webhookEndpoint.createdAt))).map(shape),
    );
  },

  get(endpointId: string): Promise<Static<typeof Endpoint>> {
    return transaction(async () => shape(await endpointRow(endpointId)));
  },

  async update(
    endpointId: string,
    patch: Static<typeof EndpointPatch>,
  ): Promise<Static<typeof Endpoint>> {
    const url = patch.url === undefined ? undefined : await checkedUrl(patch.url);
    return transaction(async () => {
      const before = await endpointRow(endpointId);
      const [after] = await db
        .update(webhookEndpoint)
        .set({
          ...(url !== undefined && { url }),
          ...(patch.description !== undefined && { description: patch.description }),
          ...(patch.events !== undefined && { events: patch.events }),
          ...(patch.status !== undefined && {
            status: patch.status,
            pausedReason: patch.status === 'paused' ? 'BY_USER' : null,
          }),
          updatedAt: new Date(),
        })
        .where(eq(webhookEndpoint.id, endpointId))
        .returning();
      const updated = after as EndpointRow;
      const changes = diff(before, updated, ['url', 'description', 'events', 'status']);
      if (Object.keys(changes).length > 0) {
        await audit({
          action:
            patch.status === 'active' && before.status === 'paused'
              ? 'webhook.resumed'
              : 'webhook.updated',
          target: { type: 'webhook', id: endpointId },
          changes,
        });
      }
      return shape(updated);
    });
  },

  remove(endpointId: string): Promise<void> {
    return transaction(async () => {
      const found = await endpointRow(endpointId);
      await db.delete(webhookEndpoint).where(eq(webhookEndpoint.id, endpointId));
      await audit({
        action: 'webhook.deleted',
        target: { type: 'webhook', id: endpointId },
        changes: { url: { before: found.url } },
      });
    });
  },

  /** A new secret, shown once; the old one keeps signing for 24 hours. */
  rotate(endpointId: string): Promise<Static<typeof EndpointWithSecret>> {
    const secret = newSecret();
    return transaction(async () => {
      const found = await endpointRow(endpointId);
      const [after] = await db
        .update(webhookEndpoint)
        .set({
          secret: encrypt(secret),
          previousSecret: found.secret,
          previousUntil: new Date(Date.now() + GRACE_MS),
          updatedAt: new Date(),
        })
        .where(eq(webhookEndpoint.id, endpointId))
        .returning();
      await audit({
        action: 'webhook.secret_rotated',
        target: { type: 'webhook', id: endpointId },
      });
      return { ...shape(after as EndpointRow), secret };
    });
  },

  /** Sends a `webhook.test` event to this endpoint. */
  async test(endpointId: string): Promise<{ eventId: string }> {
    const found = await transaction(() => endpointRow(endpointId));
    if (found.status !== 'active') throw WebhookError.ENDPOINT_PAUSED();
    const eventId = await emitWebhook('webhook.test', { endpointId }, { only: endpointId });
    return { eventId: eventId as string };
  },

  /** The endpoint's latest deliveries, newest first. */
  deliveries(endpointId: string): Promise<Static<typeof Delivery>[]> {
    return transaction(async () => {
      await endpointRow(endpointId);
      const rows = await db
        .select({ delivery: webhookDelivery, type: webhookEvent.type })
        .from(webhookDelivery)
        .innerJoin(webhookEvent, eq(webhookEvent.id, webhookDelivery.eventId))
        .where(eq(webhookDelivery.endpointId, endpointId))
        .orderBy(desc(webhookDelivery.createdAt), desc(webhookDelivery.id))
        .limit(100);
      return rows.map(({ delivery, type }) => ({
        id: delivery.id,
        eventId: delivery.eventId,
        type,
        status: delivery.status,
        attempts: delivery.attempts,
        responseStatus: delivery.responseStatus,
        lastError: delivery.lastError,
        nextAttemptAt: delivery.nextAttemptAt,
        createdAt: delivery.createdAt,
        finishedAt: delivery.finishedAt,
        replayOf: delivery.replayOf,
      }));
    });
  },

  /** Sends a delivery's event again, with the same event id, as a new delivery. */
  async replay(
    workspaceId: string,
    endpointId: string,
    deliveryId: string,
  ): Promise<{ deliveryId: string; eventId: string }> {
    const created = await transaction(async () => {
      const endpoint = await endpointRow(endpointId);
      if (endpoint.status !== 'active') throw WebhookError.ENDPOINT_PAUSED();
      const [original] = await db
        .select()
        .from(webhookDelivery)
        .where(and(eq(webhookDelivery.id, deliveryId), eq(webhookDelivery.endpointId, endpointId)));
      if (!original) throw new NotFoundException('Delivery not found');
      const id = Bun.randomUUIDv7();
      await db
        .insert(webhookDelivery)
        .values({ id, endpointId, eventId: original.eventId, replayOf: original.id });
      await audit({
        action: 'webhook.replayed',
        target: { type: 'webhook', id: endpointId },
        changes: { event: { after: original.eventId } },
      });
      return { deliveryId: id, eventId: original.eventId };
    });
    await startDelivery(workspaceId, created.deliveryId);
    return created;
  },
};
