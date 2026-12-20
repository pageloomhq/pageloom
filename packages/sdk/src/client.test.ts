import { describe, expect, it } from 'bun:test';
import {
  Pageloom,
  PageloomConnectionError,
  PageloomError,
  verifyWebhook,
  WebhookSignatureError,
} from './index';

type Seen = { method: string; url: string; headers: Headers; body: unknown };

function mock(answers: Array<Response | Error>) {
  const seen: Seen[] = [];
  const fetch = (async (input: URL | string, init: RequestInit = {}) => {
    seen.push({
      method: init.method ?? 'GET',
      url: String(input),
      headers: new Headers(init.headers),
      body: init.body,
    });
    const next = answers.shift();
    if (!next) throw new Error('no more answers');
    if (next instanceof Error) throw next;
    return next;
  }) as typeof globalThis.fetch;
  const client = new Pageloom({
    apiKey: 'sk_test_abc',
    workspaceId: 'ws 1',
    baseUrl: 'https://api.test/',
    fetch,
  });
  return { client, seen };
}

const json = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json', ...headers },
  });

describe('Pageloom client', () => {
  it('sends the key, the workspace path and query', async () => {
    const { client, seen } = mock([json({ assets: [], next: null })]);
    await client.assets.list({ q: 'logo', limit: 5 });
    expect(seen[0]?.url).toBe('https://api.test/v1/workspaces/ws%201/assets?q=logo&limit=5');
    expect(seen[0]?.headers.get('authorization')).toBe('Bearer sk_test_abc');
    expect(seen[0]?.headers.has('idempotency-key')).toBe(false);
  });

  it('retries a POST on 503 and network failures under one Idempotency-Key', async () => {
    const { client, seen } = mock([
      new Response('busy', { status: 503, headers: { 'retry-after': '0' } }),
      new TypeError('socket hang up'),
      json({ id: 'job_1', status: 'queued' }),
    ]);
    const job = await client.jobs.create({ templateId: 't', output: 'zip', records: [{}] });
    expect(job.id).toBe('job_1');
    expect(seen).toHaveLength(3);
    const keys = seen.map((s) => s.headers.get('idempotency-key'));
    expect(keys[0]).toBeTruthy();
    expect(new Set(keys).size).toBe(1);
  });

  it('uses the caller Idempotency-Key and never retries PUT', async () => {
    const { client, seen } = mock([json({ revision: 2, warnings: [] })]);
    await client.templates.publish('t1', { idempotencyKey: 'mine' }).catch(() => {});
    expect(seen[0]?.headers.get('idempotency-key')).toBe('mine');

    const put = mock([new Response('', { status: 503 })]);
    await expect(
      put.client.templates.saveDraft('t1', { template: {}, revision: 1 }),
    ).rejects.toBeInstanceOf(PageloomError);
    expect(put.seen).toHaveLength(1);
  });

  it('sends acceptBreaking only when given, and the regression check body', async () => {
    const { client, seen } = mock([json({ number: 2 }), json({ number: 3 }), json({ sets: [] })]);
    await client.templates.publish('t1');
    await client.templates.publish('t1', { acceptBreaking: true });
    await client.templates.regression('t1', { against: 2 });
    expect(seen[0]?.body).toBeFalsy();
    expect(JSON.parse(seen[1]?.body as string)).toEqual({ acceptBreaking: true });
    expect(seen[2]?.url).toBe('https://api.test/v1/workspaces/ws%201/templates/t1/regression');
    expect(JSON.parse(seen[2]?.body as string)).toEqual({ against: 2 });
  });

  it('retries while the same Idempotency-Key is still running', async () => {
    const { client, seen } = mock([
      json({ code: 'IDEMPOTENCY_IN_PROGRESS', message: 'still running' }, 409, {
        'retry-after': '0',
      }),
      json({ id: 'job_2', status: 'queued' }),
    ]);
    expect((await client.jobs.create({ templateId: 't', output: 'zip', records: [{}] })).id).toBe(
      'job_2',
    );
    expect(seen).toHaveLength(2);
    const other = mock([json({ code: 'NOTHING_TO_ROLL_BACK', message: 'no' }, 409)]);
    await expect(other.client.templates.rollback('t', 'production')).rejects.toBeInstanceOf(
      PageloomError,
    );
    expect(other.seen).toHaveLength(1);
  });

  it('throws PageloomError with code, details and request id', async () => {
    const { client } = mock([
      json(
        {
          statusCode: 422,
          error: 'Unprocessable Entity',
          message: 'The data does not match the template; every problem is listed.',
          code: 'DATA_INVALID',
          requestId: 'req_1',
          details: { errors: [{ code: 'data.required', path: '/name' }] },
        },
        422,
      ),
    ]);
    const failure = await client.templates
      .generate('t1', { environment: 'production', data: {} })
      .catch((e: unknown) => e);
    expect(failure).toBeInstanceOf(PageloomError);
    const e = failure as PageloomError;
    expect([e.status, e.code, e.requestId]).toEqual([422, 'DATA_INVALID', 'req_1']);
    expect((e.details.errors as unknown[]).length).toBe(1);
  });

  it('gives up after the retries with a connection error', async () => {
    const { client, seen } = mock([new TypeError('a'), new TypeError('b'), new TypeError('c')]);
    await expect(client.credits.get()).rejects.toBeInstanceOf(PageloomConnectionError);
    expect(seen).toHaveLength(3);
  });

  it('reads a PDF with its file name and warnings', async () => {
    const warnings = [{ code: 'html.unsupported', message: 'float', stage: 'html' }];
    const { client, seen } = mock([
      new Response(new Uint8Array([37, 80, 68, 70]), {
        headers: {
          'content-type': 'application/pdf',
          'content-disposition': 'attachment; filename="hello.pdf"',
          'x-pageloom-warnings': encodeURIComponent(JSON.stringify(warnings)),
          'x-request-id': 'req_2',
        },
      }),
    ]);
    const pdf = await client.html.render({ document: { html: '<p>Hi</p>' } });
    expect(new TextDecoder().decode(pdf.bytes)).toBe('%PDF');
    expect(pdf.fileName).toBe('hello.pdf');
    expect(pdf.warnings).toEqual(warnings);
    expect(pdf.requestId).toBe('req_2');
    expect(JSON.parse(String(seen[0]?.body))).toEqual({ document: { html: '<p>Hi</p>' } });
  });

  it('waits for a job and pages through assets', async () => {
    const { client } = mock([
      json({ id: 'j', status: 'running' }),
      json({ id: 'j', status: 'succeeded', url: 'https://files.test/j.zip' }),
      json({ assets: [{ id: 'a1' }], next: 'a1' }),
      json({ assets: [{ id: 'a2' }], next: null }),
    ]);
    const job = await client.jobs.wait('j', { intervalMs: 1 });
    expect(job.status).toBe('succeeded');
    const ids: string[] = [];
    for await (const asset of client.assets.all()) ids.push(asset.id);
    expect(ids).toEqual(['a1', 'a2']);
  });

  it('uploads files as multipart', async () => {
    const { client, seen } = mock([json({ id: 'a1' })]);
    await client.assets.upload(new Uint8Array([1, 2, 3]), { name: 'logo.png' });
    const form = seen[0]?.body as FormData;
    expect(form.get('name')).toBe('logo.png');
    expect((form.get('file') as File).size).toBe(3);
  });
});

describe('verifyWebhook', () => {
  const secret = 'whsec_test';
  const body = JSON.stringify({ id: 'evt_1', type: 'job.succeeded', data: { jobId: 'j' } });
  const sign = (s: string, t: number) =>
    new Bun.CryptoHasher('sha256', s).update(`${t}.${body}`).digest('hex');

  it('accepts a signature from any current secret', async () => {
    const header = `t=1000,v1=${sign('whsec_old', 1000)},v1=${sign(secret, 1000)}`;
    const event = await verifyWebhook(body, header, secret, { now: 1010 });
    expect(event.id).toBe('evt_1');
  });

  it('refuses a wrong, old or missing signature', async () => {
    const good = `t=1000,v1=${sign(secret, 1000)}`;
    await expect(verifyWebhook(body, good, 'whsec_other', { now: 1000 })).rejects.toBeInstanceOf(
      WebhookSignatureError,
    );
    await expect(verifyWebhook(body, good, secret, { now: 2000 })).rejects.toBeInstanceOf(
      WebhookSignatureError,
    );
    await expect(verifyWebhook(`${body} `, good, secret, { now: 1000 })).rejects.toBeInstanceOf(
      WebhookSignatureError,
    );
    await expect(verifyWebhook(body, null, secret)).rejects.toBeInstanceOf(WebhookSignatureError);
  });
});
