// API keys (build item 3.5 part B, adr/0141): shown once, stored hashed; scopes within the maker's
// role; test keys free and marked; pinned environments; renew with grace; revoke.
import { describe, expect, it } from 'bun:test';
import { build, type TemplateDocument } from '@pageloom/core';
import { SQL } from 'bun';
import { hasDatabase } from '../../../test/env';
import { addMember, json, type Session, signUp, startApp } from '../../../test/helpers';

const fonts = { fonts: [{ id: 'body', family: 'Noto Sans', source: 'builtin' as const }] };
const invoice: TemplateDocument = build.template(
  [build.section([build.heading(1, [build.text('Invoice '), build.field('number')])])],
  fonts,
);
const ws = (s: Session) => `/v1/workspaces/${s.workspaceId}`;

/** A request with an API key and nothing else: no cookie, no origin. */
function withKey(key: string, path: string, body?: unknown, method?: string) {
  const base = startApp();
  return fetch(`${base}${path}`, {
    method: method ?? (body === undefined ? 'GET' : 'POST'),
    headers: {
      authorization: `Bearer ${key}`,
      ...(body !== undefined && { 'content-type': 'application/json' }),
    },
    ...(body !== undefined && { body: JSON.stringify(body) }),
  });
}

async function setPlan(s: Session, plan: string) {
  const sql = new SQL(process.env.DATABASE_URL as string, { max: 1 });
  await sql.begin(async (tx) => {
    await tx`select set_config('app.tenant_id', ${s.workspaceId}, true)`;
    await tx`update workspace_settings set plan = ${plan}`;
  });
  await sql.close();
}

async function makeKey(s: Session, body: Record<string, unknown>) {
  const response = await s.call(`${ws(s)}/api-keys`, { body });
  expect(response.status).toBe(201);
  return json(response);
}

async function published(s: Session): Promise<string> {
  const created = await json(
    await s.call(`${ws(s)}/templates`, { body: { name: 'Invoice', template: invoice } }),
  );
  expect(
    (await s.call(`${ws(s)}/templates/${created.id}/publish`, { method: 'POST' })).status,
  ).toBe(201);
  return created.id;
}

const balance = async (s: Session) => (await json(await s.call(`${ws(s)}/credits`))).balance;

describe.skipIf(!hasDatabase)('api keys', () => {
  it('makes test keys on the free plan, shows the key once and refuses live keys', async () => {
    const ann = await signUp('Ann');
    const live = await ann.call(`${ws(ann)}/api-keys`, { body: { name: 'Server', mode: 'live' } });
    expect(live.status).toBe(403);
    expect((await json(live)).code).toBe('PLAN_LIMIT');

    const key = await makeKey(ann, { name: 'CI', mode: 'test' });
    expect(key.key).toMatch(/^sk_test_[A-Za-z0-9_-]{40,}$/);
    expect(key).toMatchObject({
      name: 'CI',
      mode: 'test',
      scopes: ['read', 'generate'],
      environment: null,
      status: 'active',
      preview: `sk_test_…${key.key.slice(-4)}`,
    });
    const list = await json(await ann.call(`${ws(ann)}/api-keys`));
    expect(list).toHaveLength(1);
    expect(list[0].key).toBeUndefined();
    // Only the hash is stored.
    expect(JSON.stringify(list)).not.toContain(key.key);
    // The key tells an integration which workspace it works in.
    const me = await withKey(key.key, '/v1/key');
    expect(me.status).toBe(200);
    expect(await json(me)).toMatchObject({
      keyId: key.id,
      name: 'CI',
      workspaceId: ann.workspaceId,
      scopes: ['read', 'generate'],
      test: true,
    });
    const session = await ann.call('/v1/key');
    expect((await json(session)).code).toBe('NOT_A_KEY');
    expect((await withKey('sk_test_nope', '/v1/key')).status).toBe(401);
  });

  it('generates free, marked PDFs with a test key', async () => {
    const ann = await signUp('Ann');
    const id = await published(ann);
    const { key } = await makeKey(ann, { name: 'CI', mode: 'test' });
    const before = await balance(ann);
    const body = { version: 1, data: { number: 'T-1' } };
    const marked = await withKey(key, `${ws(ann)}/templates/${id}/generate`, body);
    expect(marked.status).toBe(200);
    const markedPdf = new Uint8Array(await marked.arrayBuffer());
    expect(new TextDecoder().decode(markedPdf.slice(0, 5))).toBe('%PDF-');
    const plain = await ann.call(`${ws(ann)}/templates/${id}/generate`, { body });
    const plainPdf = new Uint8Array(await plain.arrayBuffer());
    // The mark is drawn faint, through a graphics state the plain PDF does not have.
    const text = (bytes: Uint8Array) => new TextDecoder('latin1').decode(bytes);
    expect(text(markedPdf)).toContain('/ca 0.18');
    expect(text(plainPdf)).not.toContain('/ca 0.18');
    await Bun.sleep(150);
    // The session's generation was charged; the key's was not.
    expect(await balance(ann)).toBe(before - 1);
    const usage = await json(await ann.call(`${ws(ann)}/usage`));
    expect(
      usage.map((u: { test: boolean; credits: number }) => [u.test, u.credits]).sort(),
    ).toEqual([
      [false, 1],
      [true, 0],
    ]);

    // A job with a test key is free too, and says so.
    const job = await json(
      await withKey(key, `${ws(ann)}/jobs`, {
        templateId: id,
        version: 1,
        output: 'zip',
        records: [{ number: '1' }, { number: '2' }],
      }),
    );
    expect(job).toMatchObject({ status: 'queued', test: true });
    const end = Date.now() + 5_000;
    let done = job;
    while (done.status !== 'succeeded' && done.status !== 'failed' && Date.now() < end) {
      await Bun.sleep(100);
      done = await json(await withKey(key, `${ws(ann)}/jobs/${job.id}`));
    }
    expect(done.status).toBe('succeeded');
    expect(await balance(ann)).toBe(before - 1);
  });

  it('charges live keys and pins them to their environment', async () => {
    const ann = await signUp('Ann');
    await setPlan(ann, 'pro');
    const id = await published(ann);
    const deployed = await ann.call(`${ws(ann)}/templates/${id}/environments/production`, {
      method: 'PUT',
      body: { version: 1 },
    });
    expect(deployed.status).toBe(200);
    const { key } = await makeKey(ann, { name: 'Prod', mode: 'live', environment: 'production' });
    const before = await balance(ann);
    const ok = await withKey(key, `${ws(ann)}/templates/${id}/generate`, { data: { number: '1' } });
    expect(ok.status).toBe(200);
    expect(ok.headers.get('x-pageloom-version')).toBe('1');
    await ok.arrayBuffer();
    await Bun.sleep(150);
    expect(await balance(ann)).toBe(before - 1);
    for (const choice of [{ version: 1 }, { environment: 'staging' }]) {
      const refused = await withKey(key, `${ws(ann)}/templates/${id}/generate`, {
        ...choice,
        data: { number: '1' },
      });
      expect(refused.status).toBe(403);
      expect((await json(refused)).code).toBe('KEY_PINNED');
    }
  });

  it('keeps keys to their scopes, their workspace and their maker’s role', async () => {
    const ann = await signUp('Ann');
    const bob = await signUp('Bob');
    const id = await published(ann);
    const { key } = await makeKey(ann, { name: 'Reader', mode: 'test', scopes: ['read'] });
    expect((await withKey(key, `${ws(ann)}/templates`)).status).toBe(200);
    const refused = await withKey(key, `${ws(ann)}/templates/${id}/generate`, {
      version: 1,
      data: {},
    });
    expect(refused.status).toBe(403);
    expect(await json(refused)).toMatchObject({
      code: 'MISSING_SCOPE',
      details: { scope: 'generate' },
    });
    // No key manages keys or settings, whatever its scopes.
    const full = await makeKey(ann, {
      name: 'All',
      mode: 'test',
      scopes: ['read', 'generate', 'templates', 'release', 'webhooks', 'audit'],
    });
    expect((await withKey(full.key, `${ws(ann)}/api-keys`)).status).toBe(403);
    expect(
      (await withKey(full.key, `${ws(ann)}/settings`, { requireTwoFactor: false }, 'PATCH')).status,
    ).toBe(403);
    // Another workspace.
    const other = await withKey(key, `${ws(bob)}/templates`);
    expect(other.status).toBe(403);
    expect((await json(other)).code).toBe('TENANT_MISMATCH');
    // An unknown key.
    expect((await withKey(`sk_test_${'x'.repeat(43)}`, `${ws(ann)}/templates`)).status).toBe(401);

    // Editors and viewers do not manage keys.
    const eve = await signUp('Eve');
    await addMember(ann, eve, 'editor');
    expect(
      (
        await eve.call(`/v1/workspaces/${ann.workspaceId}/api-keys`, {
          body: { name: 'x', mode: 'test' },
        })
      ).status,
    ).toBe(403);
  });

  it('records what a key does under the key in the audit log', async () => {
    const ann = await signUp('Ann');
    const { id: keyId, key } = await makeKey(ann, {
      name: 'Builder',
      mode: 'test',
      scopes: ['read', 'templates'],
    });
    const created = await withKey(key, `${ws(ann)}/templates`, {
      name: 'Via key',
      template: invoice,
    });
    expect(created.status).toBe(201);
    const events = await json(await ann.call(`${ws(ann)}/audit-events?action=template.created`));
    expect(events.events[0]).toMatchObject({ actorType: 'api_key', actorId: keyId });
  });

  it('renews with a grace period and revokes at once', async () => {
    const ann = await signUp('Ann');
    const old = await makeKey(ann, { name: 'Rotating', mode: 'test' });
    const path = `${ws(ann)}/templates`;
    const renewed = await json(
      await ann.call(`${ws(ann)}/api-keys/${old.id}/renew`, { body: { graceHours: 1 } }),
    );
    expect(renewed.key).not.toBe(old.key);
    expect(renewed).toMatchObject({ name: 'Rotating', mode: 'test', scopes: ['read', 'generate'] });
    // Both work during the grace period.
    expect((await withKey(old.key, path)).status).toBe(200);
    expect((await withKey(renewed.key, path)).status).toBe(200);
    const listed = await json(await ann.call(`${ws(ann)}/api-keys/${old.id}`));
    expect(listed.replacedBy).toBe(renewed.id);
    expect(new Date(listed.expiresAt).getTime()).toBeGreaterThan(Date.now());

    // No grace: the old key stops now.
    const again = await json(
      await ann.call(`${ws(ann)}/api-keys/${renewed.id}/renew`, { body: { graceHours: 0 } }),
    );
    expect((await withKey(renewed.key, path)).status).toBe(401);
    expect((await withKey(again.key, path)).status).toBe(200);

    const revoked = await ann.call(`${ws(ann)}/api-keys/${again.id}`, { method: 'DELETE' });
    expect((await json(revoked)).status).toBe('revoked');
    expect((await withKey(again.key, path)).status).toBe(401);
    const renewRevoked = await ann.call(`${ws(ann)}/api-keys/${again.id}/renew`, { body: {} });
    expect(renewRevoked.status).toBe(409);
  });
});
