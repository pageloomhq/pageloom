// Templates, versions, environments and rollback (build item 3.2), on a real port against
// PostgreSQL as the app role. The check: old versions stay identical after an upgrade.

import { afterAll, describe, expect, it } from 'bun:test';
import { build, hashTemplate, type TemplateDocument } from '@pageloom/core';
import { engineVersion, LATEST_PROFILE } from '@pageloom/engine';
import { SQL } from 'bun';
import { hasDatabase } from '../../../test/env';
import { addMember, json, type Session, signUp } from '../../../test/helpers';

const invoice = (title: string): TemplateDocument =>
  build.template([build.section([build.heading(1, title), build.paragraph('Thank you.')])]);

const base = (s: Session) => `/v1/workspaces/${s.workspaceId}/templates`;

async function createTemplate(s: Session, title = 'Invoice') {
  const response = await s.call(base(s), { body: { name: title, template: invoice(title) } });
  expect(response.status).toBe(201);
  return json(response);
}

async function publish(s: Session, id: string) {
  const response = await s.call(`${base(s)}/${id}/publish`, { method: 'POST' });
  expect(response.status).toBe(201);
  return json(response);
}

async function saveDraft(s: Session, id: string, title: string) {
  const current = await json(await s.call(`${base(s)}/${id}`));
  const response = await s.call(`${base(s)}/${id}/draft`, {
    method: 'PUT',
    body: { template: invoice(title), revision: current.draftRevision },
  });
  expect(response.status).toBe(200);
  return json(response);
}

describe.skipIf(!hasDatabase)('templates', () => {
  const sql = new SQL(process.env.DATABASE_URL as string, { max: 1 });
  afterAll(() => sql.close());

  it('creates a template with a blank draft, or the one given', async () => {
    const ann = await signUp('Ann');
    const blank = await json(await ann.call(base(ann), { body: { name: 'Blank' } }));
    expect(blank).toMatchObject({ name: 'Blank', draftRevision: 1, latestVersion: null });
    expect(blank.draft.formatVersion).toBe(2);
    const given = await createTemplate(ann);
    expect(given.draft).toEqual(invoice('Invoice'));
    const list = (await json(await ann.call(base(ann)))) as { name: string }[];
    expect(list.map((t) => t.name).sort()).toEqual(['Blank', 'Invoice']);
  });

  it('refuses a template that is not valid, listing every problem', async () => {
    const ann = await signUp('Ann');
    const response = await ann.call(base(ann), {
      body: { name: 'Broken', template: { formatVersion: 3, sections: 'no' } },
    });
    expect(response.status).toBe(422);
    const body = await json(response);
    expect(body.code).toBe('TEMPLATE_INVALID');
    expect(body.details.errors.length).toBeGreaterThan(0);
  });

  it('refuses a draft saved over a newer one', async () => {
    const ann = await signUp('Ann');
    const created = await createTemplate(ann);
    const first = await saveDraft(ann, created.id, 'First');
    expect(first.revision).toBe(2);
    const stale = await ann.call(`${base(ann)}/${created.id}/draft`, {
      method: 'PUT',
      body: { template: invoice('Stale'), revision: 1 },
    });
    expect(stale.status).toBe(409);
    expect(await json(stale)).toMatchObject({ code: 'DRAFT_CHANGED', details: { revision: 2 } });
    const draft = (await json(await ann.call(`${base(ann)}/${created.id}`))).draft;
    expect(draft).toEqual(invoice('First'));
  });

  it('publishes numbered versions that record the engine, its profile and what they require', async () => {
    const ann = await signUp('Ann');
    const created = await createTemplate(ann);
    const v1 = await publish(ann, created.id);
    expect(v1).toMatchObject({
      number: 1,
      engineVersion,
      profile: LATEST_PROFILE.name,
      requires: { engine: engineVersion },
      hash: await hashTemplate(invoice('Invoice')),
    });
    expect(Object.keys(v1.requires.plugins).length).toBeGreaterThan(0);
    await saveDraft(ann, created.id, 'Second');
    expect((await publish(ann, created.id)).number).toBe(2);
    const versions = (await json(await ann.call(`${base(ann)}/${created.id}/versions`))) as {
      number: number;
    }[];
    expect(versions.map((v) => v.number)).toEqual([2, 1]);
  });

  it('keeps old versions identical after later drafts, publishes and an engine upgrade', async () => {
    const ann = await signUp('Ann');
    const created = await createTemplate(ann);
    await publish(ann, created.id);
    const [stored] = await sql.begin(async (tx) => {
      await tx`select set_config('app.tenant_id', ${ann.workspaceId}, true)`;
      return tx`select template, hash from template_version where template_id = ${created.id}`;
    });
    await saveDraft(ann, created.id, 'Changed');
    await publish(ann, created.id);

    const v1 = await json(await ann.call(`${base(ann)}/${created.id}/versions/1`));
    expect(v1.template).toEqual(invoice('Invoice'));
    expect(JSON.stringify(v1.template)).toBe(stored.template);
    expect(await hashTemplate(v1.template)).toBe(stored.hash);

    // The rows are history: nothing, not even the app, can change a published version.
    await expect(
      sql.begin(async (tx) => {
        await tx`select set_config('app.tenant_id', ${ann.workspaceId}, true)`;
        await tx`update template_version set template = '{}' where template_id = ${created.id}`;
      }),
    ).rejects.toThrow(/never changed/);

    // A version published by a newer engine than this one is refused, not rendered differently.
    await sql.begin(async (tx) => {
      await tx`select set_config('app.tenant_id', ${ann.workspaceId}, true)`;
      await tx`insert into template_version (id, template_id, number, template, hash, engine_version, profile, requires)
        values (${Bun.randomUUIDv7()}, ${created.id}, 3, ${stored.template}, ${stored.hash}, '99.0.0', '9',
                ${{ engine: '99.0.0', plugins: {} }})`;
    });
    const future = await ann.call(`${base(ann)}/${created.id}/resolve?version=3`);
    expect(future.status).toBe(409);
    expect(await json(future)).toMatchObject({ code: 'TEMPLATE_CANNOT_RENDER' });
    const pinned = await json(await ann.call(`${base(ann)}/${created.id}/resolve?version=1`));
    expect(pinned).toMatchObject({ number: 1, template: invoice('Invoice') });
  });

  it('serves each environment the version deployed to it, and rolls back', async () => {
    const owner = await signUp('Olive');
    const editor = await signUp('Edith');
    await addMember(owner, editor, 'editor');
    const created = await createTemplate(owner);
    const path = `${base(owner)}/${created.id}`;
    for (const title of ['Second', 'Third']) {
      await publish(owner, created.id);
      await saveDraft(owner, created.id, title);
    }
    await publish(owner, created.id); // versions 1, 2, 3

    const resolve = async (who: Session, environment: string) =>
      who.call(`${path}/resolve?environment=${environment}`);
    expect((await resolve(owner, 'production')).status).toBe(404);

    const deploy = (who: Session, environment: string, version: number) =>
      who.call(`${path}/environments/${environment}`, { method: 'PUT', body: { version } });
    expect((await deploy(editor, 'staging', 2)).status).toBe(200);
    expect((await deploy(editor, 'production', 2)).status).toBe(403);
    // Spellings the guard and validation could read differently are production too.
    for (const odd of ['production%20', '%20production', 'Production', 'productio%6E']) {
      expect((await deploy(editor, odd, 2)).status).toBe(403);
    }
    expect((await deploy(owner, 'production', 1)).status).toBe(200);
    expect((await deploy(owner, 'production', 3)).status).toBe(200);
    expect((await deploy(owner, 'production', 9)).status).toBe(404);

    expect((await json(await resolve(editor, 'staging'))).number).toBe(2);
    expect((await json(await resolve(editor, 'production'))).number).toBe(3);
    expect((await json(await owner.call(path))).environments).toEqual({
      staging: 2,
      production: 3,
    });

    const rollback = (who: Session, environment: string) =>
      who.call(`${path}/environments/${environment}/rollback`, { method: 'POST' });
    expect((await rollback(editor, 'production')).status).toBe(403);
    const back = await rollback(owner, 'production');
    expect(back.status).toBe(201);
    expect(await json(back)).toMatchObject({
      environment: 'production',
      version: 1,
      rollback: true,
    });
    expect((await json(await resolve(owner, 'production'))).number).toBe(1);
    // Version 1 was the first: there is nothing before it.
    const none = await rollback(owner, 'production');
    expect(none.status).toBe(409);
    expect(await json(none)).toMatchObject({ code: 'NOTHING_TO_ROLL_BACK' });

    const history = (await json(await owner.call(`${path}/deployments`))) as {
      environment: string;
      version: number;
      rollback: boolean;
    }[];
    expect(
      history.map((d) => `${d.environment} ${d.version}${d.rollback ? ' rollback' : ''}`),
    ).toEqual(['production 1 rollback', 'production 3', 'production 1', 'staging 2']);
  });

  it('needs exactly one pin', async () => {
    const ann = await signUp('Ann');
    const created = await createTemplate(ann);
    const both = await ann.call(`${base(ann)}/${created.id}/resolve?environment=staging&version=1`);
    expect(both.status).toBe(400);
    expect((await ann.call(`${base(ann)}/${created.id}/resolve`)).status).toBe(400);
  });

  it('files templates in folders with tags, and finds them by name, folder or tag', async () => {
    const ann = await signUp('Ann');
    const make = async (name: string, folder: string, tags: string[]) => {
      const response = await ann.call(base(ann), { body: { name, folder, tags } });
      expect(response.status).toBe(201);
      return json(response);
    };
    const invoice = await make('Invoice 100%', 'Finance/Invoices', ['Billing', 'billing', ' EU ']);
    expect(invoice.folder).toBe('Finance/Invoices');
    expect(invoice.tags).toEqual(['billing', 'eu']);
    await make('Quote', 'Finance', ['sales']);
    await make('Letter', '', []);
    await make('Financed loan', 'Finance-old', []);

    const names = async (query: string) =>
      (await json(await ann.call(`${base(ann)}${query}`)))
        .map((t: { name: string }) => t.name)
        .sort();
    expect(await names('?folder=Finance')).toEqual(['Invoice 100%', 'Quote']);
    expect(await names('?folder=Finance/Invoices')).toEqual(['Invoice 100%']);
    expect(await names('?tag=BILLING')).toEqual(['Invoice 100%']);
    expect(await names('?q=voice')).toEqual(['Invoice 100%']);
    // `%` and `_` are matched as written.
    expect(await names('?q=100%25')).toEqual(['Invoice 100%']);
    expect(await names('?q=_')).toEqual([]);

    for (const folder of ['/Finance', 'Finance/', 'a//b', 'a/b/c/d/e/f']) {
      expect((await ann.call(base(ann), { body: { name: 'x', folder } })).status).toBe(400);
    }

    const moved = await ann.call(`${base(ann)}/${invoice.id}`, {
      method: 'PATCH',
      body: { name: 'Invoice', folder: 'Archive', tags: ['old'] },
    });
    expect(moved.status).toBe(200);
    expect(await json(moved)).toMatchObject({ name: 'Invoice', folder: 'Archive', tags: ['old'] });
    expect(await names('?folder=Archive')).toEqual(['Invoice']);
  });

  it('pages the list with a cursor in X-Next-Cursor, newest change first', async () => {
    const ann = await signUp('Ann');
    for (const name of ['One', 'Two', 'Three']) {
      expect((await ann.call(base(ann), { body: { name } })).status).toBe(201);
    }
    const first = await ann.call(`${base(ann)}?limit=2`);
    expect((await json(first)).map((t: { name: string }) => t.name)).toEqual(['Three', 'Two']);
    const cursor = first.headers.get('x-next-cursor') as string;
    expect(cursor).toBeTruthy();
    const second = await ann.call(`${base(ann)}?limit=2&cursor=${cursor}`);
    expect((await json(second)).map((t: { name: string }) => t.name)).toEqual(['One']);
    expect(second.headers.get('x-next-cursor')).toBeNull();
    const all = await ann.call(base(ann));
    expect(await json(all)).toHaveLength(3);
    const bad = await ann.call(`${base(ann)}?cursor=nonsense`);
    expect(bad.status).toBe(400);
    expect((await json(bad)).code).toBe('CURSOR_INVALID');
  });

  it('lets viewers read but not write', async () => {
    const owner = await signUp('Olive');
    const viewer = await signUp('Victor');
    await addMember(owner, viewer, 'viewer');
    const created = await createTemplate(owner);
    expect((await viewer.call(`${base(owner)}/${created.id}`)).status).toBe(200);
    expect((await viewer.call(base(owner), { body: { name: 'Mine' } })).status).toBe(403);
    expect(
      (await viewer.call(`${base(owner)}/${created.id}/publish`, { method: 'POST' })).status,
    ).toBe(403);
  });

  it("never reaches another workspace's template, even through one's own workspace", async () => {
    const ann = await signUp('Ann');
    const bob = await signUp('Bob');
    const bobs = await createTemplate(bob, 'Secret');
    // Ann asks in her own workspace for Bob's template id: row-level security hides it.
    for (const suffix of ['', '/versions', '/deployments', '/resolve?version=1']) {
      const response = await ann.call(`${base(ann)}/${bobs.id}${suffix}`);
      expect(`${suffix} ${response.status}`).toBe(`${suffix} 404`);
    }
    const publishing = await ann.call(`${base(ann)}/${bobs.id}/publish`, { method: 'POST' });
    expect(publishing.status).toBe(404);
    expect((await json(await ann.call(base(ann)))).length).toBe(0);
  });
});
