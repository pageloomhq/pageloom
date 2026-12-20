// Image assets (build item 3.8a, adr/0142): upload and import, cleaned once, deduplicated, served
// by variant, soft-deleted unless a published version uses them.
import { afterAll, describe, expect, it } from 'bun:test';
import { build, type TemplateDocument } from '@pageloom/core';
import { hasDatabase } from '../../../test/env';
import { addMember, json, type Session, signUp, startApp } from '../../../test/helpers';

const corpus = new URL('../../../../worker/test-files/assets/', import.meta.url);
const file = async (name: string) => Bun.file(new URL(name, corpus)).arrayBuffer();
const ws = (s: Session) => `/v1/workspaces/${s.workspaceId}`;

/** A multipart upload as a signed-in browser sends it. */
async function upload(s: Session, name: string, bytes?: ArrayBuffer) {
  const form = new FormData();
  form.append('file', new File([bytes ?? (await file(name))], name));
  return fetch(`${startApp()}${ws(s)}/assets`, {
    method: 'POST',
    headers: { cookie: s.cookie, origin: startApp() },
    body: form,
  });
}

// Stands in for a website with images.
const site = Bun.serve({
  port: 0,
  async fetch(request) {
    const path = new URL(request.url).pathname;
    if (path === '/photo.jpg') return new Response(await file('progressive.jpg'));
    if (path === '/moved') return Response.redirect('/photo.jpg', 302);
    if (path === '/page') return new Response('<!doctype html><html></html>');
    return new Response('missing', { status: 404 });
  },
});
afterAll(() => site.stop(true));
const at = (path: string) => `http://localhost:${site.port}${path}`;

describe.skipIf(!hasDatabase)('assets', () => {
  it('previews a kept-linked picture without storing it, and refuses web pages', async () => {
    const ann = await signUp('Ann');
    const linked = (url: string) =>
      ann.call(`${ws(ann)}/assets/linked?url=${encodeURIComponent(url)}`);
    const photo = await linked(at('/photo.jpg'));
    expect(photo.status).toBe(200);
    expect(photo.headers.get('content-type')).toBe('image/jpeg');
    expect(new Uint8Array(await photo.arrayBuffer()).slice(0, 2)).toEqual(
      new Uint8Array([0xff, 0xd8]),
    );
    expect((await json(await ann.call(`${ws(ann)}/assets`))).assets).toEqual([]);
    const page = await linked(at('/page'));
    expect(page.status).toBe(422);
    expect(await json(page)).toMatchObject({ details: { code: 'not_an_image' } });
    expect((await linked(at('/missing'))).status).toBe(422);
  });

  it('uploads, cleans and dedupes an image, and serves each variant', async () => {
    const ann = await signUp('Ann');
    const response = await upload(ann, 'rotated-gps.jpg');
    expect(response.status).toBe(201);
    const created = await json(response);
    expect(created).toMatchObject({
      kind: 'image',
      name: 'rotated-gps.jpg',
      mime: 'image/jpeg',
      width: 20,
      height: 40,
      source: 'upload',
      sourceFormat: 'jpeg',
    });
    // The same file again is the same asset.
    expect((await json(await upload(ann, 'rotated-gps.jpg'))).id).toBe(created.id);
    const normalized = await ann.call(`${ws(ann)}/assets/${created.id}/content`);
    expect(normalized.headers.get('content-type')).toBe('image/jpeg');
    const bytes = new Uint8Array(await normalized.arrayBuffer());
    expect(new TextDecoder('latin1').decode(bytes)).not.toContain('TestCam');
    const sha = new Bun.CryptoHasher('sha256').update(bytes).digest('hex');
    expect(sha).toBe(created.checksum);
    const original = await ann.call(`${ws(ann)}/assets/${created.id}/content?variant=original`);
    expect(new TextDecoder('latin1').decode(await original.arrayBuffer())).toContain('TestCam');
    const thumb = await ann.call(`${ws(ann)}/assets/${created.id}/content?variant=thumb`);
    expect(thumb.headers.get('content-type')).toBe('image/webp');
    const list = await json(await ann.call(`${ws(ann)}/assets?q=rotated`));
    expect(list).toMatchObject({ assets: [{ id: created.id }], next: null });
    // The studio's library lists pictures only.
    const images = await json(await ann.call(`${ws(ann)}/assets?kind=image`));
    expect(images.assets.map((a: { id: string }) => a.id)).toEqual([created.id]);
    expect((await json(await ann.call(`${ws(ann)}/assets?kind=pdf`))).assets).toEqual([]);
  });

  it('refuses what is not a usable image with its code, and keeps viewers out', async () => {
    const ann = await signUp('Ann');
    for (const [name, code] of [
      ['bomb.png', 'image_too_large'],
      ['page.html', 'not_an_image'],
      ['truncated.jpg', 'image_corrupt'],
    ]) {
      const response = await upload(ann, name as string);
      expect(response.status).toBe(422);
      expect(await json(response)).toMatchObject({
        code: 'IMAGE_REJECTED',
        details: { code },
      });
    }
    expect((await json(await ann.call(`${ws(ann)}/assets`))).assets).toHaveLength(0);
    const vic = await signUp('Vic');
    await addMember(ann, vic, 'viewer');
    const form = new FormData();
    form.append('file', new File([await file('plain.jpg')], 'plain.jpg'));
    const refused = await fetch(`${startApp()}/v1/workspaces/${ann.workspaceId}/assets`, {
      method: 'POST',
      headers: { cookie: vic.cookie, origin: startApp() },
      body: form,
    });
    expect(refused.status).toBe(403);
  });

  it('imports from a link through the safe fetcher, following redirects', async () => {
    const ann = await signUp('Ann');
    const imported = await ann.call(`${ws(ann)}/assets/import`, { body: { url: at('/moved') } });
    expect(imported.status).toBe(201);
    expect(await json(imported)).toMatchObject({
      source: 'url-import',
      name: 'moved',
      width: 64,
      height: 48,
    });
    for (const [path, code] of [
      ['/page', 'not_an_image'],
      ['/gone', 'image_not_found'],
    ]) {
      const response = await ann.call(`${ws(ann)}/assets/import`, {
        body: { url: at(path as string) },
      });
      expect((await json(response)).details.code).toBe(code);
    }
  });

  it('deletes softly, and not while a published version uses the asset', async () => {
    const ann = await signUp('Ann');
    const { id } = await json(await upload(ann, 'transparent.png'));
    const template: TemplateDocument = build.template(
      [build.section([build.image({ kind: 'asset', assetId: id })])],
      { fonts: [{ id: 'body', family: 'Noto Sans', source: 'builtin' }] },
    );
    const created = await json(
      await ann.call(`${ws(ann)}/templates`, { body: { name: 'Logo', template } }),
    );
    expect(
      (await ann.call(`${ws(ann)}/templates/${created.id}/publish`, { method: 'POST' })).status,
    ).toBe(201);
    // The asset is embedded when the template renders.
    const pdf = await ann.call(`${ws(ann)}/templates/${created.id}/generate`, {
      body: { version: 1, data: {} },
    });
    expect(pdf.status).toBe(200);
    const text = new TextDecoder('latin1').decode(await pdf.arrayBuffer());
    expect(text).toContain('/Subtype /Image');
    expect(text).toContain('/SMask');
    const refused = await ann.call(`${ws(ann)}/assets/${id}`, { method: 'DELETE' });
    expect(refused.status).toBe(409);
    expect((await json(refused)).code).toBe('ASSET_IN_USE');

    const other = await json(await upload(ann, 'palette.png'));
    expect((await ann.call(`${ws(ann)}/assets/${other.id}`, { method: 'DELETE' })).status).toBe(
      204,
    );
    expect((await ann.call(`${ws(ann)}/assets/${other.id}`)).status).toBe(404);
    // Another workspace's asset is not found when rendering.
    const bob = await signUp('Bob');
    const stolen = await json(
      await bob.call(`${ws(bob)}/templates`, { body: { name: 'Stolen', template } }),
    );
    await bob.call(`${ws(bob)}/templates/${stolen.id}/publish`, { method: 'POST' });
    const failed = await bob.call(`${ws(bob)}/templates/${stolen.id}/generate`, {
      body: { version: 1, data: {} },
    });
    expect(failed.status).toBe(422);
    expect(JSON.stringify(await json(failed))).toContain('image.not_found');
    // Uploading it again brings it back.
    expect((await json(await upload(ann, 'palette.png'))).id).toBe(other.id);
  });
});
