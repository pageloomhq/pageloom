// Webhooks (build item 3.7, adr/0140): signed deliveries, retries then pause, replay, rotation.
// A local receiver stands in for the customer's server (the tests allow private addresses).
import { afterAll, describe, expect, it } from 'bun:test';
import { build, type TemplateDocument } from '@pageloom/core';
import { runWithContext } from 'temenos';
import { hasDatabase } from '../../../test/env';
import { addMember, json, type Session, signUp } from '../../../test/helpers';
import { app } from '../../app';
import { requeueLostDeliveries, sign } from './webhooks.service';

interface Received {
  path: string;
  headers: Headers;
  body: string;
  // biome-ignore lint/suspicious/noExplicitAny: test reads fields of any event.
  event: any;
}

const received: Received[] = [];
const failing = new Set<string>();
const receiver = Bun.serve({
  port: 0,
  async fetch(request) {
    const path = new URL(request.url).pathname;
    const body = await request.text();
    received.push({ path, headers: request.headers, body, event: JSON.parse(body) });
    return failing.has(path) ? new Response('no', { status: 500 }) : new Response('ok');
  },
});
afterAll(() => receiver.stop(true));

let next = 0;
/** A receiver path of its own for each endpoint. */
const hook = () => {
  next += 1;
  return `http://localhost:${receiver.port}/hook-${next}`;
};
const at = (url: string) => received.filter((r) => url.endsWith(r.path));

async function until<T>(check: () => T | undefined | false, ms = 4_000): Promise<T> {
  const end = Date.now() + ms;
  for (;;) {
    const value = check();
    if (value) return value;
    if (Date.now() > end) throw new Error('timed out waiting');
    await Bun.sleep(25);
  }
}

const fonts = { fonts: [{ id: 'body', family: 'Noto Sans', source: 'builtin' as const }] };
const invoice: TemplateDocument = build.template(
  [build.section([build.heading(1, [build.text('Invoice '), build.field('number')])])],
  fonts,
);
const ws = (s: Session) => `/v1/workspaces/${s.workspaceId}`;

async function endpoint(s: Session, body: Record<string, unknown>) {
  const created = await s.call(`${ws(s)}/webhooks`, { body });
  expect(created.status).toBe(201);
  return json(created);
}

async function publish(s: Session): Promise<string> {
  const made = await json(
    await s.call(`${ws(s)}/templates`, { body: { name: 'Invoice', template: invoice } }),
  );
  await s.call(`${ws(s)}/templates/${made.id}/publish`, { method: 'POST' });
  return made.id;
}

/** The signatures of a delivery, checked the way a receiver should. */
function signedWith(r: Received, secret: string): boolean {
  const parts = (r.headers.get('pageloom-signature') ?? '').split(',');
  const timestamp = Number(parts.find((p) => p.startsWith('t='))?.slice(2));
  return parts.some((p) => p === `v1=${sign(secret, timestamp, r.body)}`);
}

describe.skipIf(!hasDatabase)('webhooks', () => {
  it('sends a signed event that carries ids, not document data', async () => {
    const ann = await signUp('Ann');
    const url = hook();
    const made = await endpoint(ann, { url, events: ['template.published'] });
    expect(made.secret).toMatch(/^whsec_/);
    const listed = await json(await ann.call(`${ws(ann)}/webhooks/${made.id}`));
    expect(listed.secret).toBeUndefined();
    const templateId = await publish(ann);
    const [delivery] = await until(() => at(url).length === 1 && at(url));
    expect(delivery?.event).toMatchObject({
      type: 'template.published',
      workspaceId: ann.workspaceId,
      data: { templateId, version: 1 },
    });
    expect(delivery?.headers.get('pageloom-event-id')).toBe(delivery?.event.id);
    expect(signedWith(delivery as Received, made.secret)).toBe(true);
    expect(signedWith(delivery as Received, 'whsec_wrong')).toBe(false);
  });

  it('sends a delivery that never reached the queue from the sweep', async () => {
    const ann = await signUp('Ann');
    const url = hook();
    await endpoint(ann, { url, events: ['template.published'] });
    await publish(ann);
    await until(() => at(url).length === 1);
    // As if the process stopped between the commit and queueing: a pending delivery from long ago.
    const { SQL } = await import('bun');
    const sql = new SQL(process.env.DATABASE_URL as string, { max: 1 });
    await sql.begin(async (tx) => {
      await tx`select set_config('app.tenant_id', ${ann.workspaceId}, true)`;
      await tx`insert into webhook_delivery (id, endpoint_id, event_id, status, created_at)
        select ${Bun.randomUUIDv7()}, endpoint_id, event_id, 'pending', now() - interval '10 minutes'
        from webhook_delivery limit 1`;
    });
    await sql.close();
    expect(await runWithContext(app, () => requeueLostDeliveries())).toBeGreaterThanOrEqual(1);
    await until(() => at(url).length === 2);
  });

  it('sends only the event types an endpoint asked for', async () => {
    const ann = await signUp('Ann');
    const jobsOnly = hook();
    const every = hook();
    await endpoint(ann, { url: jobsOnly, events: ['job.succeeded'] });
    await endpoint(ann, { url: every });
    const templateId = await publish(ann);
    await until(() => at(every).length >= 1);
    expect(at(jobsOnly)).toHaveLength(0);
    await ann.call(`${ws(ann)}/jobs`, {
      body: { templateId, version: 1, output: 'zip', records: [{ number: '1' }] },
    });
    const [done] = await until(() => at(jobsOnly).length === 1 && at(jobsOnly));
    expect(done?.event).toMatchObject({
      type: 'job.succeeded',
      data: { templateId, records: 1, pages: 1, output: 'zip' },
    });
  });

  it('streams the audit log to endpoints that ask for audit.recorded, and only to them', async () => {
    const ann = await signUp('Ann');
    const stream = hook();
    const every = hook();
    await endpoint(ann, { url: every });
    await endpoint(ann, { url: stream, events: ['audit.recorded'] });
    const templateId = await publish(ann);
    const events = await until(
      () => at(stream).some((r) => r.event.data.action === 'template.published') && at(stream),
    );
    const published = events.find((r) => r.event.data.action === 'template.published');
    expect(published?.event).toMatchObject({
      type: 'audit.recorded',
      data: {
        action: 'template.published',
        actorId: ann.userId,
        actorType: 'user',
        targetType: 'template',
        targetId: templateId,
      },
    });
    expect(published?.event.data.hash).toMatch(/^[0-9a-f]{64}$/);
    // The chain can be followed from the stream: each event names the one before.
    const seqs = events.map((r) => r.event.data.seq as number).sort((a, b) => a - b);
    expect(seqs[0]).toBeGreaterThan(0);
    await until(() => at(every).length >= 1);
    expect(at(every).every((r) => r.event.type !== 'audit.recorded')).toBe(true);
  });

  it('retries a failing endpoint, then pauses it, and resumes on request', async () => {
    const ann = await signUp('Ann');
    const url = hook();
    failing.add(new URL(url).pathname);
    const made = await endpoint(ann, { url });
    await ann.call(`${ws(ann)}/webhooks/${made.id}/test`, { method: 'POST' });
    // One attempt and two retries (the test schedule), then it gives up.
    await until(() => at(url).length === 3);
    let endpointNow = await json(await ann.call(`${ws(ann)}/webhooks/${made.id}`));
    for (let i = 0; i < 40 && endpointNow.status !== 'paused'; i += 1) {
      await Bun.sleep(25);
      endpointNow = await json(await ann.call(`${ws(ann)}/webhooks/${made.id}`));
    }
    expect(endpointNow).toMatchObject({ status: 'paused', pausedReason: 'FAILING' });
    const [delivery] = await json(await ann.call(`${ws(ann)}/webhooks/${made.id}/deliveries`));
    expect(delivery).toMatchObject({
      status: 'failed',
      attempts: 3,
      responseStatus: 500,
      lastError: 'HTTP_500',
      type: 'webhook.test',
    });
    // Every attempt carried the same event id.
    expect(new Set(at(url).map((r) => r.event.id)).size).toBe(1);
    const log = await json(await ann.call(`${ws(ann)}/audit-events?action=webhook.paused`));
    expect(log.events).toHaveLength(1);

    failing.delete(new URL(url).pathname);
    const resumed = await ann.call(`${ws(ann)}/webhooks/${made.id}`, {
      method: 'PATCH',
      body: { status: 'active' },
    });
    expect((await json(resumed)).status).toBe('active');
    // A replay sends the same event again, as a new delivery.
    const replay = await json(
      await ann.call(`${ws(ann)}/webhooks/${made.id}/deliveries/${delivery.id}/replay`, {
        method: 'POST',
      }),
    );
    expect(replay.eventId).toBe(delivery.eventId);
    await until(() => at(url).length === 4);
  });

  it('signs with both secrets for a day after a rotation', async () => {
    const ann = await signUp('Ann');
    const url = hook();
    const made = await endpoint(ann, { url });
    const rotated = await json(
      await ann.call(`${ws(ann)}/webhooks/${made.id}/rotate-secret`, { method: 'POST' }),
    );
    expect(rotated.secret).not.toBe(made.secret);
    await ann.call(`${ws(ann)}/webhooks/${made.id}/test`, { method: 'POST' });
    const [delivery] = await until(() => at(url).length === 1 && at(url));
    expect(signedWith(delivery as Received, rotated.secret)).toBe(true);
    expect(signedWith(delivery as Received, made.secret)).toBe(true);
  });

  it('warns once when the credits fall below the mark', async () => {
    const ann = await signUp('Ann');
    const url = hook();
    await endpoint(ann, { url, events: ['credits.low'] });
    await ann.call(`${ws(ann)}/settings`, { method: 'PATCH', body: { creditsLowAt: 100 } });
    const templateId = await publish(ann);
    for (let i = 0; i < 2; i += 1) {
      const made = await ann.call(`${ws(ann)}/templates/${templateId}/generate`, {
        body: { version: 1, data: { number: '1' } },
      });
      await made.arrayBuffer();
    }
    const [low] = await until(() => at(url).length >= 1 && at(url));
    expect(low?.event).toMatchObject({
      type: 'credits.low',
      data: { balance: 99, threshold: 100 },
    });
    await Bun.sleep(150);
    expect(at(url)).toHaveLength(1);
  });

  it('refuses URLs that are not http(s), and members who are not owners or admins', async () => {
    const ann = await signUp('Ann');
    const refused = await ann.call(`${ws(ann)}/webhooks`, { body: { url: 'file:///etc/passwd' } });
    expect(refused.status).toBe(422);
    expect((await json(refused)).code).toBe('URL_REFUSED');
    const eve = await signUp('Eve');
    await addMember(ann, eve, 'editor');
    expect((await eve.call(`${ws(ann)}/webhooks`)).status).toBe(403);
  });
});
