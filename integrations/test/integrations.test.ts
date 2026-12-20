// The Zapier, Make and n8n apps (build item 5.3c, adr/0170) against the API they call: every
// request they make names a route and method in docs/api/openapi.json, every event they subscribe
// to is a webhook event type, and the Zapier app's steps behave as Zapier runs them.
import { describe, expect, it } from 'bun:test';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { description as nodeDescription } from '../n8n/nodes/Pageloom/Pageloom.node';
import { PageloomTrigger } from '../n8n/nodes/Pageloom/PageloomTrigger.node';

const root = join(import.meta.dir, '..');
const openapi = JSON.parse(readFileSync(join(root, '../docs/api/openapi.json'), 'utf8')) as {
  paths: Record<string, Record<string, { requestBody?: unknown }>>;
};
const zapier = createRequire(import.meta.url)('../zapier/index.js');

const WORKSPACE = 'ws_1';
const API = 'https://api.example.test';

/** The OpenAPI path a concrete or templated request path matches, or undefined. */
function route(method: string, path: string): string | undefined {
  const parts = path.split('?')[0]?.split('/') ?? [];
  return Object.keys(openapi.paths).find((candidate) => {
    const want = candidate.split('/');
    return (
      want.length === parts.length &&
      want.every((p, i) => p.startsWith('{') || p === parts[i]) &&
      openapi.paths[candidate]?.[method.toLowerCase()] !== undefined
    );
  });
}

const webhookEvents = (() => {
  const body = openapi.paths['/v1/workspaces/{workspaceId}/webhooks']?.post?.requestBody as {
    content: {
      'application/json': { schema: { properties: { events: { items: { enum: string[] } } } } };
    };
  };
  return new Set(body.content['application/json'].schema.properties.events.items.enum);
})();

// A Zapier `z` that answers like the Pageloom API and records each request.
interface Sent {
  url: string;
  method: string;
  body?: Record<string, unknown>;
}
function fakeZapier(answers: Record<string, unknown> = {}) {
  const sent: Sent[] = [];
  const stashed: unknown[] = [];
  class ZapError extends Error {
    constructor(
      message: string,
      readonly code?: string,
      readonly status?: number,
    ) {
      super(message);
    }
  }
  const z = {
    sent,
    stashed,
    errors: { Error: ZapError, RefreshAuthError: class extends ZapError {} },
    async request(options: Sent & { raw?: boolean }) {
      const method = options.method ?? 'GET';
      sent.push({ url: options.url, method, ...(options.body && { body: options.body }) });
      const path = new URL(options.url).pathname;
      const data =
        path === '/v1/key'
          ? { workspaceId: WORKSPACE, workspaceName: 'Acme', name: 'Zapier', scopes: [] }
          : (answers[`${method} ${path}`] ?? {});
      return { status: 200, data, headers: new Headers({ 'x-pageloom-pages': '2' }) };
    },
    stashFile(response: unknown, _length: unknown, name: string, type: string) {
      stashed.push({ response, name, type });
      return `stashed:${name}`;
    },
  };
  return z;
}

const bundle = (inputData: Record<string, unknown> = {}, extra: Record<string, unknown> = {}) => ({
  authData: { apiUrl: `${API}/`, apiKey: 'sk_test_x' },
  inputData,
  ...extra,
});

describe('Zapier app', () => {
  it('tests the connection with the key and labels it with the workspace', async () => {
    const z = fakeZapier();
    const me = await zapier.authentication.test(z, bundle());
    expect(me.workspaceName).toBe('Acme');
    expect(z.sent).toEqual([{ url: `${API}/v1/key`, method: 'GET' }]);
    expect(zapier.authentication.connectionLabel).toContain('{{workspaceName}}');
    const request = zapier.beforeRequest[0]({ url: 'x', headers: {} }, z, bundle());
    expect(request.headers.authorization).toBe('Bearer sk_test_x');
  });

  it('makes a PDF file from a template and JSON data', async () => {
    const z = fakeZapier();
    const out = await zapier.creates.generate_pdf.operation.perform(
      z,
      bundle({ templateId: 't1', data: '{"number":"A-1"}', fileName: 'march.pdf' }),
    );
    expect(out).toEqual({ file: 'stashed:march.pdf', fileName: 'march.pdf', pages: 2 });
    const post = z.sent.at(-1) as Sent;
    expect(post.url).toBe(`${API}/v1/workspaces/${WORKSPACE}/templates/t1/generate`);
    expect(post.body).toMatchObject({ data: { number: 'A-1' }, environment: 'production' });
  });

  it('subscribes to finished jobs with a webhook and removes it again', async () => {
    const z = fakeZapier({ [`POST /v1/workspaces/${WORKSPACE}/webhooks`]: { id: 'wh_1' } });
    const hook = zapier.triggers.job_finished.operation;
    const made = await hook.performSubscribe(
      z,
      bundle({}, { targetUrl: 'https://hooks.zapier.test/1' }),
    );
    expect(made).toEqual({ id: 'wh_1' });
    expect(z.sent.at(-1)?.body).toMatchObject({
      url: 'https://hooks.zapier.test/1',
      events: ['job.succeeded', 'job.failed'],
    });
    await hook.performUnsubscribe(z, bundle({}, { subscribeData: { id: 'wh_1' } }));
    expect(z.sent.at(-1)).toMatchObject({
      method: 'DELETE',
      url: `${API}/v1/workspaces/${WORKSPACE}/webhooks/wh_1`,
    });
    const [event] = await hook.perform(
      z,
      bundle(
        {},
        { cleanedRequest: { id: 'e1', type: 'job.succeeded', data: { jobId: 'j1', pages: 3 } } },
      ),
    );
    expect(event).toMatchObject({ id: 'e1', type: 'job.succeeded', jobId: 'j1', pages: 3 });
  });

  it('turns error answers into Zapier errors with Pageloom’s message', () => {
    const z = fakeZapier();
    const answer = { status: 422, json: { code: 'DATA_INVALID', message: 'Bad data.' } };
    expect(() => zapier.afterResponse[0](answer, z)).toThrow('Bad data.');
    expect(() => zapier.afterResponse[0]({ status: 401, json: {} }, z)).toThrow(
      z.errors.RefreshAuthError,
    );
  });

  it('calls only routes the API has', async () => {
    const z = fakeZapier({
      [`GET /v1/workspaces/${WORKSPACE}/templates`]: [{ id: 't1', name: 'Invoice' }],
      [`GET /v1/workspaces/${WORKSPACE}/jobs`]: [],
      [`POST /v1/workspaces/${WORKSPACE}/webhooks`]: { id: 'wh' },
    });
    const b = bundle(
      { templateId: 't1', data: '{}', records: '[{}]' },
      { targetUrl: 'https://h', subscribeData: { id: 'wh' } },
    );
    for (const trigger of Object.values(zapier.triggers) as {
      operation: Record<string, Function>;
    }[]) {
      for (const step of ['perform', 'performList', 'performSubscribe', 'performUnsubscribe']) {
        if (step === 'perform' && (trigger.operation.type as unknown) === 'hook') continue;
        await trigger.operation[step]?.(z, { ...b, cleanedRequest: {} });
      }
    }
    for (const create of Object.values(zapier.creates) as { operation: { perform: Function } }[]) {
      await create.operation.perform(z, b);
    }
    for (const call of z.sent) {
      expect(
        route(call.method, new URL(call.url).pathname),
        `${call.method} ${call.url}`,
      ).toBeDefined();
    }
    expect(z.sent.length).toBeGreaterThan(6);
  });
});

function jsonFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? jsonFiles(path) : name.endsWith('.json') ? [path] : [];
  });
}

/** `/v1/workspaces/{{connection.workspaceId}}/…` and n8n's `={{$parameter.x}}` as one segment. */
const concrete = (url: string) =>
  url
    .replace(/^=/, '')
    .replace(/^\{\{(?:connection|parameters)\.apiUrl\}\}/, '')
    .replace(/\{\{[^}]*\}\}/g, 'x')
    .replace(/\$\{[^}]*\}/g, 'x');

describe('Make app', () => {
  const files = jsonFiles(join(root, 'make'));
  const calls = files.flatMap((file) => {
    const json = JSON.parse(readFileSync(file, 'utf8')) as { url?: string; method?: string };
    return json.url ? [{ file, method: json.method ?? 'GET', url: json.url }] : [];
  });

  it('is valid JSON and keeps the key out of its logs', () => {
    expect(files.length).toBeGreaterThan(10);
    const base = JSON.parse(readFileSync(join(root, 'make/base.json'), 'utf8'));
    expect(base.log.sanitize).toContain('request.headers.authorization');
  });

  it('calls only routes the API has, and only webhook events it sends', () => {
    expect(calls.length).toBeGreaterThanOrEqual(6);
    for (const call of calls) {
      expect(route(call.method, concrete(call.url)), `${call.file}`).toBeDefined();
    }
    const attach = JSON.parse(
      readFileSync(join(root, 'make/webhooks/job-finished/attach.json'), 'utf8'),
    );
    for (const event of attach.body.events) expect(webhookEvents.has(event)).toBe(true);
  });
});

describe('n8n node', () => {
  /** Every `routing.request` in the node's description. */
  function requests(value: unknown, found: { method?: string; url: string }[] = []) {
    if (Array.isArray(value)) for (const v of value) requests(v, found);
    else if (value && typeof value === 'object') {
      const o = value as Record<string, unknown>;
      if (o.request && typeof (o.request as { url?: unknown }).url === 'string') {
        found.push(o.request as { method?: string; url: string });
      }
      for (const v of Object.values(o)) requests(v, found);
    }
    return found;
  }

  it('calls only routes the API has', () => {
    const found = requests(nodeDescription.properties);
    expect(found.length).toBe(3);
    for (const r of found) {
      expect(route(r.method ?? 'GET', concrete(r.url)), r.url).toBeDefined();
    }
  });

  it('makes a webhook for the chosen events when turned on and deletes it when turned off', async () => {
    const trigger = new PageloomTrigger();
    const staticData: Record<string, unknown> = {};
    const sent: { method?: string; url: string; body?: unknown }[] = [];
    const hooks = {
      getNodeWebhookUrl: () => 'https://n8n.test/webhook/1',
      getWorkflowStaticData: () => staticData,
      getNodeParameter: () => ['job.succeeded', 'delivery.failed'],
      getCredentials: async () => ({ apiUrl: `${API}/`, workspaceId: WORKSPACE }),
      helpers: {
        httpRequestWithAuthentication: async (
          _c: string,
          options: { method?: string; url: string; body?: unknown },
        ) => {
          sent.push(options);
          return { id: 'wh_9' };
        },
      },
    };
    const methods = trigger.webhookMethods.default;
    expect(await methods.checkExists.call(hooks)).toBe(false);
    await methods.create.call(hooks);
    expect(staticData.endpointId).toBe('wh_9');
    expect(sent[0]).toMatchObject({
      method: 'POST',
      url: `${API}/v1/workspaces/${WORKSPACE}/webhooks`,
      body: { url: 'https://n8n.test/webhook/1', events: ['job.succeeded', 'delivery.failed'] },
    });
    await methods.delete.call(hooks);
    expect(sent[1]).toMatchObject({
      method: 'DELETE',
      url: `${API}/v1/workspaces/${WORKSPACE}/webhooks/wh_9`,
    });
    for (const r of sent) expect(route(r.method ?? 'GET', new URL(r.url).pathname)).toBeDefined();
    for (const option of (trigger.description.properties[0]?.options ?? []) as {
      value: string;
    }[]) {
      expect(webhookEvents.has(option.value)).toBe(true);
    }
  });
});
