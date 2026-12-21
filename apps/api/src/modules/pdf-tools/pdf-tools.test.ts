// PDF utilities (build item 7.x, adr/0215): merge, split, reorder and rotate PDF assets, billed per
// page of the new file only when it was made; test keys are free for short files.
import { describe, expect, it } from 'bun:test';
import { parsePdf } from '@pageloom/pdf';
import { hasDatabase } from '../../../test/env';
import { json, type Session, signUp, startApp } from '../../../test/helpers';

const ws = (s: Session) => `/v1/workspaces/${s.workspaceId}`;
const balance = async (s: Session) => (await json(await s.call(`${ws(s)}/credits`))).balance;
const latin1 = (bytes: ArrayBuffer) => new TextDecoder('latin1').decode(bytes);

async function upload(s: Session, bytes: Uint8Array, name: string) {
  const form = new FormData();
  form.append('file', new File([bytes], name));
  const response = await fetch(`${startApp()}${ws(s)}/assets`, {
    method: 'POST',
    headers: { cookie: s.cookie, origin: startApp() },
    body: form,
  });
  expect(response.status).toBe(201);
  return (await json(response)).id as string;
}

/** A PDF made by the API itself: `pages` pages of A5 portrait. */
async function made(s: Session, pages: number, name: string): Promise<string> {
  const html = Array.from(
    { length: pages },
    (_, i) => `<h1 style="break-before: page">Page ${i + 1}</h1>`,
  ).join('');
  const response = await s.call(`${ws(s)}/html/render`, {
    body: { document: { html, page: { size: 'A5' } } },
  });
  expect(response.status).toBe(200);
  return upload(s, new Uint8Array(await response.arrayBuffer()), name);
}

describe.skipIf(!hasDatabase)('pdf tools', () => {
  it('merges, reorders and rotates pages, charging one credit per new page', async () => {
    const ann = await signUp('Ann');
    const a = await made(ann, 3, 'a.pdf');
    const b = await made(ann, 1, 'b.pdf');
    const start = await balance(ann);

    const merged = await ann.call(`${ws(ann)}/pdf/edit`, { body: { files: [a, b] } });
    expect(merged.status).toBe(200);
    expect(merged.headers.get('x-pageloom-pages')).toBe('4');
    expect(parsePdf(new Uint8Array(await merged.arrayBuffer())).pageCount).toBe(4);
    expect(await balance(ann)).toBe(start - 4);

    // Split and turn: page 2 of a, then b turned sideways.
    const picked = await ann.call(`${ws(ann)}/pdf/edit`, {
      body: {
        files: [a, b],
        pages: [
          { file: 0, page: 2 },
          { file: 1, page: 1, rotate: 90 },
        ],
        title: 'Picked',
        fileName: 'picked',
      },
    });
    expect(picked.status).toBe(200);
    expect(picked.headers.get('content-disposition')).toContain('picked.pdf');
    const doc = parsePdf(new Uint8Array(await picked.arrayBuffer()));
    expect(doc.pageCount).toBe(2);
    const [first, second] = [doc.page(1), doc.page(2)];
    // A sideways page swaps its size.
    expect(second.width).toBeCloseTo(first.height, 1);
    expect(await balance(ann)).toBe(start - 6);

    const locked = await ann.call(`${ws(ann)}/pdf/edit`, {
      body: { files: [b], password: { owner: 'owner-secret' } },
    });
    expect(locked.status).toBe(200);
    expect(latin1(await locked.arrayBuffer())).toContain('/Encrypt');
  });

  it('refuses what it cannot make, without charging', async () => {
    const ann = await signUp('Ann');
    const a = await made(ann, 1, 'a.pdf');
    const start = await balance(ann);
    const call = (body: unknown) => ann.call(`${ws(ann)}/pdf/edit`, { body });

    const missing = await call({ files: [a], pages: [{ file: 0, page: 5 }] });
    expect(missing.status).toBe(422);
    expect((await json(missing)).code).toBe('RENDER_FAILED');
    const unknown = await call({ files: ['nope'] });
    expect(unknown.status).toBe(422);
    expect((await json(unknown)).code).toBe('OUTPUT_INVALID');
    expect((await call({ files: [] })).status).toBe(400);
    expect(await balance(ann)).toBe(start);
  });

  it('is free with a test key, up to three pages', async () => {
    const ann = await signUp('Ann');
    const a = await made(ann, 2, 'a.pdf');
    const key = await json(
      await ann.call(`${ws(ann)}/api-keys`, { body: { name: 'CI', mode: 'test' } }),
    );
    const start = await balance(ann);
    const withKey = (body: unknown) =>
      fetch(`${startApp()}${ws(ann)}/pdf/edit`, {
        method: 'POST',
        headers: { authorization: `Bearer ${key.key}`, 'content-type': 'application/json' },
        body: JSON.stringify(body),
      });
    const short = await withKey({ files: [a] });
    expect(short.status).toBe(200);
    await short.arrayBuffer();
    const long = await withKey({ files: [a, a] });
    expect(long.status).toBe(422);
    expect((await json(long)).code).toBe('OUTPUT_INVALID');
    expect(await balance(ann)).toBe(start);
  });
});
