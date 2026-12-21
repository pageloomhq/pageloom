// Template marketplace (adr/0224): a workspace lists a published version with a picture of its first
// page; another browses, searches and installs a copy (counted on the listing); listing again replaces
// the version; staff take a listing down for good; nothing unlisted is seen by others.
import { describe, expect, it } from 'bun:test';
import { build, type TemplateDocument } from '@pageloom/core';
import { SQL } from 'bun';
import { hasDatabase } from '../../../test/env';
import { json, type Session, signUp } from '../../../test/helpers';

const certificate: TemplateDocument = build.template(
  [build.section([build.heading(1, [build.text('Certificate of '), build.field('course')])])],
  { fonts: [{ id: 'body', family: 'Noto Sans', source: 'builtin' as const }] },
);

/** A 2 × 1 PNG (signature, IHDR, IDAT, IEND). */
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAIAAAABCAYAAAD0In+KAAAAEUlEQVR4nGP4z8DwHwQZGBgYAEj4B/m3m2oVAAAAAElFTkSuQmCC',
  'base64',
).toString('base64');

const ws = (s: Session) => `/v1/workspaces/${s.workspaceId}`;

async function makeAdmin(s: Session) {
  const sql = new SQL(process.env.DATABASE_URL as string, { max: 1 });
  await sql`update "user" set role = 'admin' where id = ${s.userId}`;
  await sql.close();
}

async function published(s: Session, name: string): Promise<string> {
  const created = await json(
    await s.call(`${ws(s)}/templates`, { body: { name, template: certificate } }),
  );
  await s.call(`${ws(s)}/templates/${created.id}/publish`, { method: 'POST' });
  return created.id;
}

const listing = (overrides: Record<string, unknown> = {}) => ({
  version: 1,
  summary: 'A course certificate with the course name in large type.',
  category: 'certificates',
  tags: ['course', 'award'],
  preview: PNG,
  agree: true,
  ...overrides,
});

describe.skipIf(!hasDatabase)('marketplace', () => {
  it('lists a version, and another workspace finds, previews and installs a copy', async () => {
    const ann = await signUp('Ann');
    const name = `Course certificate ${Bun.randomUUIDv7().slice(-8)}`;
    const templateId = await published(ann, name);
    const url = `${ws(ann)}/templates/${templateId}/listing`;

    expect((await ann.call(url, { method: 'PUT', body: listing({ version: 2 }) })).status).toBe(
      404,
    );
    const notPng = await ann.call(url, {
      method: 'PUT',
      body: listing({ preview: Buffer.from('x'.repeat(64)).toString('base64') }),
    });
    expect((await json(notPng)).code).toBe('PREVIEW_INVALID');
    const noConsent = await ann.call(url, { method: 'PUT', body: listing({ agree: false }) });
    expect(noConsent.status).toBe(400);

    const listed = await ann.call(url, { method: 'PUT', body: listing() });
    expect(listed.status).toBe(200);
    const mine = await json(listed);
    expect(mine).toMatchObject({ name, mine: true, templateId, installs: 0, version: 1 });
    expect(mine.publisher).toContain('Ann');

    const bo = await signUp('Bo');
    const market = `${ws(bo)}/marketplace`;
    const found = await json(await bo.call(`${market}?q=${encodeURIComponent(name.slice(-8))}`));
    expect(found.items).toHaveLength(1);
    expect(found.items[0]).toMatchObject({ id: mine.id, mine: false, templateId: null });
    expect(
      (await json(await bo.call(`${market}?q=award&category=certificates`))).items.map(
        (l: { id: string }) => l.id,
      ),
    ).toContain(mine.id);
    expect(
      (
        await json(
          await bo.call(`${market}?q=${encodeURIComponent(name.slice(-8))}&category=letters`),
        )
      ).items,
    ).toHaveLength(0);
    // ILIKE's wildcards are taken literally.
    expect(
      (await json(await bo.call(`${market}?q=%25`))).items.map((l: { id: string }) => l.id),
    ).not.toContain(mine.id);

    const picture = await bo.call(`${market}/${mine.id}/preview`);
    expect(picture.headers.get('content-type')).toBe('image/png');
    expect(Buffer.from(await picture.arrayBuffer()).toString('base64')).toBe(PNG);

    const installed = await bo.call(`${market}/${mine.id}/install`, {
      body: { name: 'My certificate' },
    });
    expect(installed.status).toBe(201);
    const copy = await json(installed);
    expect(copy.name).toBe('My certificate');
    expect(copy.id).not.toBe(templateId);
    expect((await bo.call(`${ws(bo)}/templates/${copy.id}`)).status).toBe(200);
    expect((await json(await bo.call(`${market}/${mine.id}`))).installs).toBe(1);

    // Bo cannot see or change Ann's listing through his own workspace.
    expect((await bo.call(`${ws(bo)}/templates/${templateId}/listing`)).status).toBe(404);

    // Listing again replaces the one listing.
    await ann.call(`${ws(ann)}/templates/${templateId}/publish`, { method: 'POST' });
    const again = await json(
      await ann.call(url, { method: 'PUT', body: listing({ version: 2, category: 'other' }) }),
    );
    expect(again).toMatchObject({ id: mine.id, version: 2, category: 'other', installs: 1 });

    // Unlisting hides it; the copy stays.
    expect((await ann.call(url, { method: 'DELETE' })).status).toBe(204);
    expect((await bo.call(`${market}/${mine.id}`)).status).toBe(404);
    expect((await bo.call(`${ws(bo)}/templates/${copy.id}`)).status).toBe(200);
  });

  it('staff take a listing down for good', async () => {
    const cy = await signUp('Cy');
    const templateId = await published(cy, 'Copied logo letter');
    const url = `${ws(cy)}/templates/${templateId}/listing`;
    const mine = await json(await cy.call(url, { method: 'PUT', body: listing() }));

    const di = await signUp('Di');
    expect(
      (await di.call(`/v1/admin/marketplace/${mine.id}/remove`, { method: 'POST' })).status,
    ).toBe(403);
    await makeAdmin(di);
    expect(
      (await di.call(`/v1/admin/marketplace/${mine.id}/remove`, { method: 'POST' })).status,
    ).toBe(204);
    expect((await di.call(`${ws(di)}/marketplace/${mine.id}`)).status).toBe(404);
    expect((await json(await cy.call(url))).id).toBe(mine.id);
    const relist = await cy.call(url, { method: 'PUT', body: listing() });
    expect(relist.status).toBe(403);
    expect((await json(relist)).code).toBe('LISTING_REMOVED');
  });
});
