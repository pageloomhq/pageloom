// Post-processing (build item 3.12, adr/0148): passwords, pages of PDF assets before and after,
// and watermarks, on generations, raw HTML and jobs.
import { describe, expect, it } from 'bun:test';
import { build } from '@pageloom/core';
import { unzipSync } from 'fflate';
import { hasDatabase } from './env';
import { json, type Session, signUp, startApp } from './helpers';

const template = build.template([build.section([build.paragraph('Body')])], {
  fonts: [{ id: 'body', family: 'Noto Sans', source: 'builtin' as const }],
});
const latin1 = (bytes: ArrayBuffer | Uint8Array) => new TextDecoder('latin1').decode(bytes);
/** Page objects in a file that is not encrypted or compressed into object streams at the page. */
const pageCount = (text: string) => text.match(/\/Type\s*\/Page[^s]/g)?.length ?? 0;

async function upload(s: Session, bytes: Uint8Array, name: string) {
  const form = new FormData();
  form.append('file', new File([bytes], name));
  const response = await fetch(`${startApp()}/v1/workspaces/${s.workspaceId}/assets`, {
    method: 'POST',
    headers: { cookie: s.cookie, origin: startApp() },
    body: form,
  });
  expect(response.status).toBe(201);
  return (await json(response)).id as string;
}

describe.skipIf(!hasDatabase)('post-processing', () => {
  it('adds pages before and after, a watermark and a password; copied pages are not charged', async () => {
    const ann = await signUp('Ann');
    const ws = `/v1/workspaces/${ann.workspaceId}`;
    const cover = await ann.call(`${ws}/html/render`, {
      body: { document: { html: '<h1>Cover</h1>' } },
    });
    expect(cover.status).toBe(200);
    const coverId = await upload(ann, new Uint8Array(await cover.arrayBuffer()), 'cover.pdf');
    const created = await json(
      await ann.call(`${ws}/templates`, { body: { name: 'T', template } }),
    );
    expect(
      (await ann.call(`${ws}/templates/${created.id}/publish`, { method: 'POST' })).status,
    ).toBe(201);
    const generate = (pdf: unknown) =>
      ann.call(`${ws}/templates/${created.id}/generate`, { body: { version: 1, data: {}, pdf } });

    const start = (await json(await ann.call(`${ws}/credits`))).balance;
    const both = await generate({
      prepend: [coverId],
      append: [coverId],
      watermark: { text: 'DRAFT', pages: 'first' },
    });
    expect(both.status).toBe(200);
    expect(both.headers.get('x-pageloom-pages')).toBe('1');
    expect(pageCount(latin1(await both.arrayBuffer()))).toBe(3);
    // Only the document's own page is charged.
    expect((await json(await ann.call(`${ws}/credits`))).balance).toBe(start - 1);

    const locked = await generate({ password: { owner: 'owner-secret', permissions: ['print'] } });
    expect(locked.status).toBe(200);
    expect(latin1(await locked.arrayBuffer())).toContain('/Encrypt');

    // A picture is not a PDF; nothing is charged for a refused option.
    const png = new Uint8Array(
      await Bun.file(
        new URL('../../worker/test-files/assets/transparent.png', import.meta.url),
      ).arrayBuffer(),
    );
    const picture = await upload(ann, png, 'p.png');
    const refused = await generate({ append: [picture] });
    expect(refused.status).toBe(422);
    expect((await json(refused)).code).toBe('OUTPUT_INVALID');
    expect((await json(await generate({ prepend: ['nope'] }))).code).toBe('OUTPUT_INVALID');
    expect((await json(await ann.call(`${ws}/credits`))).balance).toBe(start - 2);
  });

  it('applies to each PDF of a zip job; a merged job takes a watermark only', async () => {
    const ann = await signUp('Ann');
    const ws = `/v1/workspaces/${ann.workspaceId}`;
    const created = await json(
      await ann.call(`${ws}/templates`, { body: { name: 'T', template } }),
    );
    await ann.call(`${ws}/templates/${created.id}/publish`, { method: 'POST' });
    const job = (output: string, pdf: unknown) =>
      ann.call(`${ws}/jobs`, {
        body: { templateId: created.id, version: 1, output, records: [{}, {}], pdf },
      });
    const merged = await job('merged', { password: { owner: 'x' } });
    expect(merged.status).toBe(422);
    expect((await json(merged)).code).toBe('OUTPUT_INVALID');
    expect((await job('merged', { watermark: { text: 'COPY' } })).status).toBe(201);

    const started = await job('zip', {
      password: { owner: 'secret' },
      watermark: { text: 'COPY' },
    });
    expect(started.status).toBe(201);
    const { id } = await json(started);
    const end = Date.now() + 8_000;
    let done: { status: string; url: string };
    for (;;) {
      done = await json(await ann.call(`${ws}/jobs/${id}`));
      if (done.status === 'succeeded' || done.status === 'failed' || Date.now() > end) break;
      await Bun.sleep(100);
    }
    expect(done.status).toBe('succeeded');
    const zip = done.url.startsWith('http') ? await fetch(done.url) : await ann.call(done.url);
    const entries = Object.values(unzipSync(new Uint8Array(await zip.arrayBuffer())));
    expect(entries).toHaveLength(2);
    for (const entry of entries) expect(latin1(entry)).toContain('/Encrypt');
  });
});
