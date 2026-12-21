// Public form links (build item 4.12d, adr/0163): the token is shown once and stored hashed; the public
// form shows only the name and data schema; refused data is never charged or counted; live PDFs are
// charged and test ones free; expiry, most uses and revoke all end in the same 404.
import { describe, expect, it } from 'bun:test';
import { build, type TemplateDocument } from '@pageloom/core';
import { SQL } from 'bun';
import { hasDatabase } from '../../../test/env';
import { addMember, json, type Session, signUp, startApp } from '../../../test/helpers';

const ticket: TemplateDocument = {
  ...build.template(
    [build.section([build.heading(1, [build.text('Ticket '), build.field('name')])])],
    {
      fonts: [{ id: 'body', family: 'Noto Sans', source: 'builtin' as const }],
    },
  ),
  dataSchema: {
    type: 'object',
    required: ['name'],
    properties: { name: { type: 'string', minLength: 1 } },
  },
  sampleData: { name: 'Secret sample' },
} as TemplateDocument;

const ws = (s: Session) => `/v1/workspaces/${s.workspaceId}`;

/** A request from anyone: no cookie. */
function anyone(path: string, body?: unknown) {
  return fetch(`${startApp()}${path}`, {
    method: body === undefined ? 'GET' : 'POST',
    headers: body === undefined ? {} : { 'content-type': 'application/json' },
    ...(body !== undefined && { body: JSON.stringify(body) }),
  });
}

/** A template with version 1 in production. */
async function deployed(s: Session, deploy = true): Promise<string> {
  const created = await json(
    await s.call(`${ws(s)}/templates`, { body: { name: 'Gig ticket', template: ticket } }),
  );
  expect(
    (await s.call(`${ws(s)}/templates/${created.id}/publish`, { method: 'POST' })).status,
  ).toBe(201);
  if (deploy) {
    const put = await s.call(`${ws(s)}/templates/${created.id}/environments/production`, {
      method: 'PUT',
      body: { version: 1 },
    });
    expect(put.status).toBe(200);
  }
  return created.id;
}

async function makeLink(s: Session, templateId: string, body: Record<string, unknown>) {
  return s.call(`${ws(s)}/templates/${templateId}/public-links`, { body });
}

const balance = async (s: Session) => (await json(await s.call(`${ws(s)}/credits`))).balance;

async function storedHashes(workspaceId: string): Promise<string[]> {
  const sql = new SQL(process.env.DATABASE_URL as string, { max: 1 });
  try {
    return await sql.begin(async (tx) => {
      await tx`select set_config('app.tenant_id', ${workspaceId}, true)`;
      return (await tx`select hash from public_link`).map((row: { hash: string }) => row.hash);
    });
  } finally {
    await sql.close();
  }
}

describe.skipIf(!hasDatabase)('public form links', () => {
  it('shows the token once, serves only name and schema, and charges live PDFs', async () => {
    const ann = await signUp('Ann');
    const templateId = await deployed(ann);
    const made = await makeLink(ann, templateId, { name: 'Box office', mode: 'live', maxUses: 2 });
    expect(made.status).toBe(201);
    const link = await json(made);
    expect(link.token).toMatch(/^pf_[A-Za-z0-9_-]{43}$/);
    expect(link).toMatchObject({
      name: 'Box office',
      mode: 'live',
      environment: 'production',
      uses: 0,
      maxUses: 2,
      status: 'active',
      path: `/f/${link.token}`,
    });
    const hash = new Bun.CryptoHasher('sha256').update(link.token).digest('hex');
    expect(await storedHashes(ann.workspaceId)).toEqual([hash]);
    const listed = await json(await ann.call(`${ws(ann)}/templates/${templateId}/public-links`));
    expect(listed).toHaveLength(1);
    expect(listed[0].token).toBeUndefined();
    expect(listed[0].preview).toBe(`${link.token.slice(0, 7)}…`);

    const form = await anyone(`/v1/public/forms/${link.token}`);
    expect(form.status).toBe(200);
    const body = await json(form);
    expect(body).toEqual({ name: 'Gig ticket', dataSchema: ticket.dataSchema, test: false });
    expect(JSON.stringify(body)).not.toContain('Secret sample');

    // Refused data is never rendered, charged or counted.
    const before = await balance(ann);
    const refused = await anyone(`/v1/public/forms/${link.token}/pdf`, { data: { name: '' } });
    expect(refused.status).toBe(422);
    expect((await json(refused)).code).toBe('DATA_INVALID');
    expect(await balance(ann)).toBe(before);

    const pdf = await anyone(`/v1/public/forms/${link.token}/pdf`, { data: { name: 'Ada' } });
    expect(pdf.status).toBe(200);
    expect(pdf.headers.get('content-type')).toBe('application/pdf');
    const bytes = new Uint8Array(await pdf.arrayBuffer());
    expect(new TextDecoder().decode(bytes.subarray(0, 5))).toBe('%PDF-');
    expect(await balance(ann)).toBe(before - 1);

    // The second use is the last.
    expect(
      (await anyone(`/v1/public/forms/${link.token}/pdf`, { data: { name: 'Bo' } })).status,
    ).toBe(200);
    const used = await anyone(`/v1/public/forms/${link.token}/pdf`, { data: { name: 'Cy' } });
    expect(used.status).toBe(404);
    expect((await json(used)).code).toBe('FORM_NOT_FOUND');
    expect((await anyone(`/v1/public/forms/${link.token}`)).status).toBe(404);
    const after = await json(await ann.call(`${ws(ann)}/templates/${templateId}/public-links`));
    expect(after[0]).toMatchObject({ uses: 2, status: 'used' });
    expect(await balance(ann)).toBe(before - 2);

    const audit = await json(await ann.call(`${ws(ann)}/audit-events?action=public_link.created`));
    expect(audit.events.map((event: { action: string }) => event.action)).toContain(
      'public_link.created',
    );
  });

  it('lets editors make free test links only, and revoking ends a link at once', async () => {
    const ann = await signUp('Ann');
    const bob = await signUp('Bob');
    await addMember(ann, bob, 'editor');
    const templateId = await deployed(ann);
    // In Bob's own workspace, Ann's template is a 404.
    const live = await makeLink(bob, templateId, { name: 'Shop', mode: 'live' });
    const asBob = (path: string, init?: Parameters<Session['call']>[1]) => bob.call(path, init);
    expect(
      (
        await asBob(`${ws(ann)}/templates/${templateId}/public-links`, {
          body: { name: 'Shop', mode: 'live' },
        })
      ).status,
    ).toBe(403);
    expect(live.status).toBe(404);
    const test = await asBob(`${ws(ann)}/templates/${templateId}/public-links`, {
      body: { name: 'Shop', mode: 'test', environment: 'production' },
    });
    expect(test.status).toBe(201);
    const link = await json(test);
    expect((await json(await anyone(`/v1/public/forms/${link.token}`))).test).toBe(true);
    const before = await balance(ann);
    const pdf = await anyone(`/v1/public/forms/${link.token}/pdf`, { data: { name: 'Ada' } });
    expect(pdf.status).toBe(200);
    await pdf.arrayBuffer();
    expect(await balance(ann)).toBe(before);

    const revoked = await asBob(`${ws(ann)}/public-links/${link.id}`, { method: 'DELETE' });
    expect(revoked.status).toBe(200);
    expect((await json(revoked)).status).toBe('revoked');
    expect((await anyone(`/v1/public/forms/${link.token}`)).status).toBe(404);
    expect(
      (await anyone(`/v1/public/forms/${link.token}/pdf`, { data: { name: 'x' } })).status,
    ).toBe(404);
  });

  it('stops a link at its daily number of PDFs, whatever address asks', async () => {
    const ann = await signUp('Ann');
    const templateId = await deployed(ann);
    const link = await json(
      await makeLink(ann, templateId, { name: 'Busy', mode: 'test', environment: 'production' }),
    );
    for (let i = 0; i < 3; i += 1) {
      const pdf = await anyone(`/v1/public/forms/${link.token}/pdf`, { data: { name: 'Ada' } });
      expect(pdf.status).toBe(200);
      await pdf.arrayBuffer();
    }
    const busy = await anyone(`/v1/public/forms/${link.token}/pdf`, { data: { name: 'Ada' } });
    expect(busy.status).toBe(429);
    expect((await json(busy)).code).toBe('FORM_BUSY');
    // Refused data is checked first and never counted.
    expect(
      (await anyone(`/v1/public/forms/${link.token}/pdf`, { data: { name: '' } })).status,
    ).toBe(422);
  });

  it('answers 404 alike for unknown tokens, undeployed templates and other workspaces', async () => {
    const ann = await signUp('Ann');
    const cy = await signUp('Cy');
    expect((await anyone('/v1/public/forms/pf_nothing-here-at-all')).status).toBe(404);
    expect((await anyone('/v1/public/forms/sk_live_not-a-form-link')).status).toBe(404);
    const draft = await deployed(ann, false);
    const link = await json(await makeLink(ann, draft, { name: 'Soon', mode: 'test' }));
    expect((await anyone(`/v1/public/forms/${link.token}`)).status).toBe(404);
    // Another workspace's template cannot get a link here.
    expect((await makeLink(cy, draft, { name: 'Steal', mode: 'test' })).status).toBe(404);
    const past = await makeLink(ann, draft, {
      name: 'Old',
      mode: 'test',
      expiresAt: new Date(Date.now() - 1000).toISOString(),
    });
    expect(past.status).toBe(400);
  });
});
