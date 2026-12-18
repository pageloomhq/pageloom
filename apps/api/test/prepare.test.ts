// The preparation stage (build item 3.8b, adr/0143): payload images (asset names, inline data URLs,
// links), linked template images, the fetch cache, maxDpi, and failures with their data path.
import { afterAll, describe, expect, it } from 'bun:test';
import { build, type TemplateDocument } from '@pageloom/core';
import { encodePng } from '@pageloom/print-images';
import { hasDatabase } from './env';
import { json, type Session, signUp, startApp } from './helpers';

const corpus = new URL('../../worker/test-files/assets/', import.meta.url);
const file = async (name: string) =>
  new Uint8Array(await Bun.file(new URL(name, corpus)).arrayBuffer());
const ws = (s: Session) => `/v1/workspaces/${s.workspaceId}`;
const fonts = { fonts: [{ id: 'body', family: 'Noto Sans', source: 'builtin' as const }] };

// A large, detailed picture, so that a smaller copy is clearly smaller.
const big = (() => {
  const width = 1600;
  const height = 800;
  // Noise does not compress, so the file's size follows its pixels.
  const rgba = crypto.getRandomValues(new Uint8Array(width * height * 4));
  for (let i = 3; i < rgba.length; i += 4) rgba[i] = 255;
  return encodePng({ width, height, rgba });
})();

let conditional = 0;
const site = Bun.serve({
  port: 0,
  async fetch(request) {
    const path = new URL(request.url).pathname;
    if (path === '/logo.png') {
      if (request.headers.get('if-none-match') === '"v1"') {
        conditional += 1;
        return new Response(null, { status: 304 });
      }
      return new Response(await file('transparent.png'), { headers: { etag: '"v1"' } });
    }
    if (path === '/big.png') return new Response(big);
    if (path === '/page') return new Response('<!doctype html><html></html>');
    return new Response('missing', { status: 404 });
  },
});
afterAll(() => site.stop(true));
const at = (path: string) => `http://localhost:${site.port}${path}`;

async function publish(s: Session, template: TemplateDocument): Promise<string> {
  const created = await json(await s.call(`${ws(s)}/templates`, { body: { name: 'T', template } }));
  expect(
    (await s.call(`${ws(s)}/templates/${created.id}/publish`, { method: 'POST' })).status,
  ).toBe(201);
  return created.id;
}

const photoTemplate = (maxDpi?: number) =>
  build.template(
    [build.section([build.image({ kind: 'binding', path: 'photo' }, maxDpi ? { maxDpi } : {})])],
    fonts,
  );

const generate = (s: Session, id: string, data: unknown) =>
  s.call(`${ws(s)}/templates/${id}/generate`, { body: { version: 1, data } });

const balance = async (s: Session) => (await json(await s.call(`${ws(s)}/credits`))).balance;

describe.skipIf(!hasDatabase)('image preparation', () => {
  it('embeds inline, linked and named images from the data', async () => {
    const ann = await signUp('Ann');
    const id = await publish(ann, photoTemplate());
    const inline = `data:image/png;base64,${Buffer.from(await file('transparent.png')).toString('base64')}`;
    for (const photo of [inline, at('/logo.png')]) {
      const response = await generate(ann, id, { photo });
      expect(response.status).toBe(200);
      expect(new TextDecoder('latin1').decode(await response.arrayBuffer())).toContain('/SMask');
    }
    // The link again: revalidated with its ETag, answered 304, served from the cache.
    const before = conditional;
    const again = await generate(ann, id, { photo: at('/logo.png') });
    expect(again.status).toBe(200);
    expect(conditional).toBe(before + 1);

    const form = new FormData();
    form.append('file', new File([await file('plain.jpg')], 'plain.jpg'));
    const uploaded = await json(
      await fetch(`${startApp()}${ws(ann)}/assets`, {
        method: 'POST',
        headers: { cookie: ann.cookie, origin: startApp() },
        body: form,
      }),
    );
    expect((await generate(ann, id, { photo: `asset:${uploaded.id}` })).status).toBe(200);
  });

  it('refuses an unusable image with its path and code, unbilled', async () => {
    const ann = await signUp('Ann');
    const id = await publish(ann, photoTemplate());
    const start = await balance(ann);
    const cases: [string, string, string][] = [
      [at('/gone'), 'image_not_found', '(404)'],
      [at('/page'), 'not_an_image', 'web page'],
      ['data:image/png;base64,AAAA', 'not_an_image', 'not an image'],
      ['data:image/png,plain', 'image_corrupt', 'base64'],
      ['https://127.0.0.1/x.png', 'image_not_found', 'photo'],
    ];
    for (const [photo, code, words] of cases) {
      const response = await generate(ann, id, { photo });
      expect(response.status).toBe(422);
      const body = await json(response);
      expect(body).toMatchObject({ code: 'IMAGE_REJECTED', details: { code, path: 'photo' } });
      expect(body.message).toContain(words);
    }
    expect(await balance(ann)).toBe(start);
  });

  it('stops a document fetching more than its budget of links, unbilled', async () => {
    const ann = await signUp('Ann');
    const before = await balance(ann);
    const html = Array.from(
      { length: 201 },
      (_, i) => `<img src="${at(`/logo.png?n=${i}`)}">`,
    ).join('');
    const answer = await ann.call(`${ws(ann)}/html/render`, { body: { document: { html } } });
    expect(answer.status).toBe(422);
    expect((await json(answer)).message).toContain('at most 200 images');
    expect(await balance(ann)).toBe(before);
  }, 60_000);

  it('makes a smaller copy for maxDpi, never a larger one', async () => {
    const ann = await signUp('Ann');
    const plain = await publish(ann, photoTemplate());
    const capped = await publish(ann, photoTemplate(72));
    const pdf = async (id: string) => {
      const bytes = await (await generate(ann, id, { photo: at('/big.png') })).arrayBuffer();
      return { size: bytes.byteLength, text: new TextDecoder('latin1').decode(bytes) };
    };
    const full = await pdf(plain);
    const small = await pdf(capped);
    // 72 dpi across the A4 body (about 6.7 inches): 482 pixels instead of 1600.
    expect(full.text).toContain('/Width 1600');
    expect(small.text).toContain('/Width 482');
    expect(small.size).toBeLessThan(full.size / 5);
  });

  it('fails a job whose record has an unusable image, naming the record', async () => {
    const ann = await signUp('Ann');
    const id = await publish(ann, photoTemplate());
    const job = await json(
      await ann.call(`${ws(ann)}/jobs`, {
        body: {
          templateId: id,
          version: 1,
          output: 'zip',
          records: [{ photo: at('/logo.png') }, { photo: at('/gone') }],
        },
      }),
    );
    let done = job;
    const end = Date.now() + 8_000;
    while (done.status !== 'failed' && done.status !== 'succeeded' && Date.now() < end) {
      await Bun.sleep(100);
      done = await json(await ann.call(`${ws(ann)}/jobs/${job.id}`));
    }
    expect(done).toMatchObject({
      status: 'failed',
      error: { code: 'IMAGE_REJECTED', reason: 'image_not_found', path: 'records[1].photo' },
    });
  });
});
