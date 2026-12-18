// HTML templates and raw HTML (build item 3.9, N5; adr/0145): placeholders filled from data,
// skipped features reported, images through the preparation stage, billed like templates.
import { afterAll, describe, expect, it } from 'bun:test';
import { unzipSync } from 'fflate';
import { hasDatabase } from '../../../test/env';
import { json, type Session, signUp, startApp } from '../../../test/helpers';

const ws = (s: Session) => `/v1/workspaces/${s.workspaceId}`;
const corpus = new URL('../../../../../packages/print-images/test-files/', import.meta.url);
const file = async (name: string) =>
  new Uint8Array(await Bun.file(new URL(name, corpus)).arrayBuffer());

// A site with a picture in a format the core does not embed.
const site = Bun.serve({
  port: 0,
  async fetch(request) {
    const path = new URL(request.url).pathname;
    if (path === '/logo.webp') return new Response(await file('lossless.webp'));
    return new Response('missing', { status: 404 });
  },
});
afterAll(() => site.stop(true));

const invoice = {
  kind: 'html',
  html: '<h1>Invoice {{number}}</h1>{{#each lines}}<p class="line">{{this}}</p>{{/each}}<div style="transform: rotateX(30deg)">x</div>',
  css: 'h1 { color: #224; } .line { margin: 0 0 12pt; }',
  page: { size: 'A5' },
  dataSchema: {
    type: 'object',
    required: ['number'],
    properties: { number: { type: 'string' }, lines: { type: 'array' } },
  },
};

const balance = async (s: Session) => (await json(await s.call(`${ws(s)}/credits`))).balance;
const lines = (n: number) => Array.from({ length: n }, (_, i) => `Line ${i + 1}`);

async function publish(s: Session, template: unknown): Promise<string> {
  const created = await s.call(`${ws(s)}/templates`, { body: { name: 'HTML', template } });
  expect(created.status).toBe(201);
  const { id, kind } = await json(created);
  expect(kind).toBe('html');
  expect((await s.call(`${ws(s)}/templates/${id}/publish`, { method: 'POST' })).status).toBe(201);
  return id;
}

describe.skipIf(!hasDatabase)('html', () => {
  it('generates from an HTML template, filled from data and billed per page', async () => {
    const ann = await signUp('Ann');
    const id = await publish(ann, invoice);
    const start = await balance(ann);
    const one = await ann.call(`${ws(ann)}/templates/${id}/generate`, {
      body: { version: 1, data: { number: 'A-1', lines: lines(2) } },
    });
    expect(one.status).toBe(200);
    expect(one.headers.get('x-pageloom-pages')).toBe('1');
    const warnings = JSON.parse(decodeURIComponent(one.headers.get('x-pageloom-warnings') ?? '[]'));
    expect(warnings.some((w: { code: string }) => w.code === 'html.unsupported')).toBe(true);
    expect(new TextDecoder('latin1').decode(await one.arrayBuffer())).toStartWith('%PDF-');
    // More lines from the data make more pages.
    const many = await ann.call(`${ws(ann)}/templates/${id}/generate`, {
      body: { version: 1, data: { number: 'A-2', lines: lines(60) } },
    });
    expect(many.status).toBe(200);
    const pages = Number(many.headers.get('x-pageloom-pages'));
    expect(pages).toBeGreaterThan(1);
    await many.arrayBuffer();
    expect(await balance(ann)).toBe(start - 1 - pages);
    // The data schema still holds.
    const bad = await ann.call(`${ws(ann)}/templates/${id}/generate`, {
      body: { version: 1, data: { lines: [] } },
    });
    expect(bad.status).toBe(422);
    expect((await json(bad)).code).toBe('DATA_INVALID');
  });

  it('refuses options an HTML template may not store, and broken HTML templates', async () => {
    const ann = await signUp('Ann');
    const response = await ann.call(`${ws(ann)}/templates`, {
      body: { name: 'X', template: { kind: 'html', html: '<p>x</p>', output: { pdfA: '2b' } } },
    });
    expect(response.status).toBe(422);
    expect(await json(response)).toMatchObject({
      code: 'TEMPLATE_INVALID',
      details: { errors: [{ code: 'html.option_not_allowed', path: 'output' }] },
    });
    const wrong = await ann.call(`${ws(ann)}/templates`, {
      body: { name: 'X', template: { kind: 'html', html: '<p>x</p>', page: { size: 'Z9' } } },
    });
    expect(wrong.status).toBe(422);
  });

  it('renders raw HTML with linked images, and dry-runs it for free', async () => {
    const ann = await signUp('Ann');
    const start = await balance(ann);
    const document = {
      html: `<p>Hello {{name}}</p><img src="http://localhost:${site.port}/logo.webp" width="40">`,
    };
    const rendered = await ann.call(`${ws(ann)}/html/render`, {
      body: { document, data: { name: 'Ann' }, fileName: 'hello' },
    });
    expect(rendered.status).toBe(200);
    expect(rendered.headers.get('content-disposition')).toContain('hello.pdf');
    expect(new TextDecoder('latin1').decode(await rendered.arrayBuffer())).toContain('/Image');
    expect(await balance(ann)).toBe(start - 1);

    const checked = await json(
      await ann.call(`${ws(ann)}/html/validate`, {
        body: { document: { html: '<p style="filter: blur(2px)">x</p>' }, layout: true },
      }),
    );
    expect(checked).toMatchObject({ ok: true, errors: [], pages: 1 });
    expect(await balance(ann)).toBe(start - 1);

    const missing = await ann.call(`${ws(ann)}/html/render`, {
      body: { document: { html: `<img src="http://localhost:${site.port}/gone.png">` } },
    });
    expect(missing.status).toBe(422);
    expect(await json(missing)).toMatchObject({
      code: 'IMAGE_REJECTED',
      details: { code: 'image_not_found', path: 'html' },
    });
    expect(await balance(ann)).toBe(start - 1);
  });

  it('uses the workspace fonts that CSS names', async () => {
    const ann = await signUp('Ann');
    const form = new FormData();
    const bold = await Bun.file(
      new URL('../../../../../assets/fonts/NotoSans-Bold.ttf', import.meta.url),
    ).arrayBuffer();
    form.append('file', new File([bold], 'brand.ttf'));
    form.append('family', 'Brand Sans');
    const uploaded = await fetch(`${startApp()}${ws(ann)}/fonts`, {
      method: 'POST',
      headers: { cookie: ann.cookie, origin: startApp() },
      body: form,
    });
    expect(uploaded.status).toBe(201);
    const rendered = await ann.call(`${ws(ann)}/html/render`, {
      body: { document: { html: '<p style="font-family: \'Brand Sans\'">Brand</p>' } },
    });
    expect(rendered.status).toBe(200);
    expect(new TextDecoder('latin1').decode(await rendered.arrayBuffer())).toContain(
      'NotoSans-Bold',
    );
  });

  it('runs a bulk job over an HTML template, one template per record', async () => {
    const ann = await signUp('Ann');
    const templateId = await publish(ann, invoice);
    const started = await ann.call(`${ws(ann)}/jobs`, {
      body: {
        templateId,
        version: 1,
        output: 'zip',
        records: [{ number: 'B-1' }, { number: 'B-2', lines: lines(60) }],
        nameField: 'number',
      },
    });
    expect(started.status).toBe(201);
    const { id } = await json(started);
    const end = Date.now() + 8_000;
    let job: { status: string; pages: number; url: string };
    for (;;) {
      job = await json(await ann.call(`${ws(ann)}/jobs/${id}`));
      if (job.status === 'succeeded' || job.status === 'failed' || Date.now() > end) break;
      await Bun.sleep(100);
    }
    expect(job.status).toBe('succeeded');
    expect(job.pages).toBeGreaterThan(2);
    const zip = job.url.startsWith('http') ? await fetch(job.url) : await ann.call(job.url);
    expect(Object.keys(unzipSync(new Uint8Array(await zip.arrayBuffer())))).toEqual([
      'B-1.pdf',
      'B-2.pdf',
    ]);
  });
});
