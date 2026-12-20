// Workspace fonts (build item 3.8c, adr/0144): uploads checked for embedding permission, Google
// Fonts families copied once from the library, fonts used by family in renders, deletes refused
// while a published version names the family.
import { afterAll, describe, expect, it } from 'bun:test';
import { build, type TemplateDocument } from '@pageloom/core';
import { compress } from 'woff2-encoder';
import { hasDatabase } from '../../../test/env';
import { addMember, json, type Session, signUp, startApp } from '../../../test/helpers';
import { toWoff } from '../../../test/woff';

const fontDir = new URL('../../../../../assets/fonts/', import.meta.url);
const font = async (name: string) =>
  new Uint8Array(await Bun.file(new URL(name, fontDir)).arrayBuffer());
const ws = (s: Session) => `/v1/workspaces/${s.workspaceId}`;

/** A copy of a font with other embedding flags (OS/2 fsType). */
function withFlags(data: Uint8Array, flags: number): Uint8Array {
  const copy = data.slice();
  const view = new DataView(copy.buffer);
  for (let i = 0; i < view.getUint16(4); i++) {
    const record = 12 + i * 16;
    if (view.getUint32(record) !== 0x4f532f32) continue;
    view.setUint16(view.getUint32(record + 8) + 8, flags);
    return copy;
  }
  throw new Error('no OS/2 table');
}

async function upload(s: Session, name: string, bytes: Uint8Array, family?: string) {
  const form = new FormData();
  form.append('file', new File([bytes], name));
  if (family) form.append('family', family);
  return fetch(`${startApp()}${ws(s)}/fonts`, {
    method: 'POST',
    headers: { cookie: s.cookie, origin: startApp() },
    body: form,
  });
}

// Stands in for the Google Fonts Developer API and its file host.
const port = Number(process.env.PAGELOOM_TEST_FONTS_PORT);
const base = `http://localhost:${port}`;
let keys: (string | null)[] = [];
const library = Bun.serve({
  port,
  async fetch(request) {
    const url = new URL(request.url);
    if (url.pathname === '/webfonts') {
      keys.push(url.searchParams.get('key'));
      return Response.json({
        kind: 'webfonts#webfontList',
        items: [
          {
            family: 'Test Sans',
            category: 'sans-serif',
            subsets: ['latin', 'greek'],
            variants: ['regular', '700'],
            files: { regular: `${base}/regular.ttf`, '700': `${base}/bold.ttf` },
            menu: `${base}/hebrew.ttf`,
          },
          {
            family: 'Other Mono',
            category: 'monospace',
            subsets: ['cyrillic'],
            variants: ['regular'],
            files: { regular: `${base}/hebrew.ttf` },
          },
          {
            family: 'Elsewhere',
            category: 'display',
            subsets: ['latin'],
            variants: ['regular'],
            files: { regular: 'https://example.com/elsewhere.ttf' },
          },
        ],
      });
    }
    const files: Record<string, string> = {
      '/regular.ttf': 'NotoSans-Regular.ttf',
      '/bold.ttf': 'NotoSans-Bold.ttf',
      '/hebrew.ttf': 'NotoSansHebrew-Regular.ttf',
    };
    const name = files[url.pathname];
    return name ? new Response(await font(name)) : new Response('missing', { status: 404 });
  },
});
afterAll(() => library.stop(true));

async function publish(s: Session, template: TemplateDocument): Promise<string> {
  const created = await json(await s.call(`${ws(s)}/templates`, { body: { name: 'T', template } }));
  expect(
    (await s.call(`${ws(s)}/templates/${created.id}/publish`, { method: 'POST' })).status,
  ).toBe(201);
  return created.id;
}

const familyTemplate = (family: string) =>
  build.template([build.section([build.paragraph('Hello')])], {
    fonts: [{ id: 'body', family, source: 'upload' }],
  });

const latin1 = async (response: Response) =>
  new TextDecoder('latin1').decode(await response.arrayBuffer());

describe.skipIf(!hasDatabase)('fonts', () => {
  it('uploads faces, lists them by family and renders with them', async () => {
    const ann = await signUp('Ann');
    const response = await upload(ann, 'bold.ttf', await font('NotoSans-Bold.ttf'), 'Brand Sans');
    expect(response.status).toBe(201);
    const bold = await json(response);
    expect(bold).toMatchObject({
      family: 'Brand Sans',
      weight: 700,
      style: 'normal',
      mime: 'font/ttf',
      source: 'upload',
    });
    // The same file again is the same face.
    expect((await json(await upload(ann, 'b.ttf', await font('NotoSans-Bold.ttf')))).id).toBe(
      bold.id,
    );
    const hebrew = await json(
      await upload(ann, 'hebrew.ttf', await font('NotoSansHebrew-Regular.ttf')),
    );
    expect(hebrew).toMatchObject({ family: 'Noto Sans Hebrew', weight: 400 });
    const list = await json(await ann.call(`${ws(ann)}/fonts`));
    expect(list.families.map((f: { family: string }) => f.family)).toEqual([
      'Brand Sans',
      'Noto Sans Hebrew',
    ]);
    const content = await ann.call(`${ws(ann)}/fonts/${bold.id}/content`);
    expect(content.headers.get('content-type')).toBe('font/ttf');
    // Fonts are not image assets.
    expect((await json(await ann.call(`${ws(ann)}/assets`))).assets).toEqual([]);

    const id = await publish(ann, familyTemplate('Brand Sans'));
    const pdf = await ann.call(`${ws(ann)}/templates/${id}/generate`, {
      body: { version: 1, data: {} },
    });
    expect(pdf.status).toBe(200);
    expect(await latin1(pdf)).toContain('NotoSans-Bold');

    // In use: kept. Not in use: deleted.
    expect((await ann.call(`${ws(ann)}/fonts/${bold.id}`, { method: 'DELETE' })).status).toBe(409);
    expect((await ann.call(`${ws(ann)}/fonts/${hebrew.id}`, { method: 'DELETE' })).status).toBe(
      204,
    );
    const after = await json(await ann.call(`${ws(ann)}/fonts`));
    expect(after.families.map((f: { family: string }) => f.family)).toEqual(['Brand Sans']);

    // Another workspace has no such font.
    const bob = await signUp('Bob');
    const theirs = await publish(bob, familyTemplate('Brand Sans'));
    const missing = await bob.call(`${ws(bob)}/templates/${theirs}/generate`, {
      body: { version: 1, data: {} },
    });
    expect(missing.status).toBe(422);
  });

  it('takes WOFF and WOFF2 files and keeps the font inside', async () => {
    const ann = await signUp('Ann');
    const bold = await font('NotoSans-Bold.ttf');
    for (const [name, bytes] of [
      ['bold.woff2', await compress(bold)],
      ['bold.woff', toWoff(bold)],
    ] as const) {
      const response = await upload(ann, name, bytes, 'Web Sans');
      expect(response.status).toBe(201);
      expect(await json(response)).toMatchObject({
        family: 'Web Sans',
        weight: 700,
        mime: 'font/ttf',
      });
    }
  });

  it('refuses what is not a usable font with its code, and keeps viewers out', async () => {
    const ann = await signUp('Ann');
    const regular = await font('NotoSans-Regular.ttf');
    const web = regular.slice();
    web.set([0x77, 0x4f, 0x46, 0x32]);
    // A WOFF2 header that claims a small font, over bytes that are not WOFF2.
    new DataView(web.buffer).setUint32(16, 1000);
    for (const [bytes, code] of [
      [withFlags(regular, 0x2), 'font_embedding_forbidden'],
      [web, 'font_invalid'],
      [new TextEncoder().encode('not a font at all'), 'not_a_font'],
    ] as const) {
      const response = await upload(ann, 'x.ttf', bytes);
      expect(response.status).toBe(422);
      expect(await json(response)).toMatchObject({ code: 'FONT_REJECTED', details: { code } });
    }
    const viewer = await signUp('Vic');
    await addMember(ann, viewer, 'viewer');
    const asViewer = { ...viewer, workspaceId: ann.workspaceId };
    expect((await upload(asViewer, 'r.ttf', regular)).status).toBe(403);
    expect((await asViewer.call(`${ws(asViewer)}/fonts`)).status).toBe(200);
  });

  it('searches the Google Fonts library and copies a family once', async () => {
    const ann = await signUp('Ann');
    keys = [];
    const found = await json(await ann.call(`${ws(ann)}/fonts/library?q=test`));
    expect(found).toEqual({
      families: [
        {
          family: 'Test Sans',
          category: 'sans-serif',
          scripts: ['latin', 'greek'],
          styles: ['400', '700'],
          preview: true,
        },
      ],
      total: 1,
    });
    // The name preview comes through the API, never from Google in the browser.
    const preview = await ann.call(`${ws(ann)}/fonts/library/preview?family=Test%20Sans`);
    expect(preview.status).toBe(200);
    expect(preview.headers.get('content-type')).toBe('font/ttf');
    expect((await preview.arrayBuffer()).byteLength).toBeGreaterThan(1000);
    expect((await ann.call(`${ws(ann)}/fonts/library/preview?family=Other%20Mono`)).status).toBe(
      404,
    );
    const cyrillic = await json(await ann.call(`${ws(ann)}/fonts/library?script=cyrillic`));
    expect(cyrillic.families.map((f: { family: string }) => f.family)).toEqual(['Other Mono']);
    const alpha = await json(await ann.call(`${ws(ann)}/fonts/library?sort=alpha&limit=2`));
    expect(alpha).toMatchObject({
      families: [{ family: 'Elsewhere' }, { family: 'Other Mono' }],
      total: 3,
    });
    // The catalog is fetched once, with the key.
    expect(keys.length).toBeLessThanOrEqual(1);
    if (keys.length === 1) expect(keys[0]).toBe('test-fonts-key');

    const added = await ann.call(`${ws(ann)}/fonts/library`, { body: { family: 'Test Sans' } });
    expect(added.status).toBe(201);
    const family = await json(added);
    expect(family).toMatchObject({
      family: 'Test Sans',
      source: 'google',
      faces: [{ weight: 400 }, { weight: 700 }],
    });
    // Again: the same faces.
    const again = await json(
      await ann.call(`${ws(ann)}/fonts/library`, {
        body: { family: 'Test Sans', styles: ['700'] },
      }),
    );
    expect(again.faces.map((f: { id: string }) => f.id)).toEqual([family.faces[1].id]);

    const id = await publish(
      ann,
      build.template([build.section([build.paragraph('Hello')])], {
        fonts: [{ id: 'body', family: 'Test Sans', source: 'google' }],
      }),
    );
    const pdf = await ann.call(`${ws(ann)}/templates/${id}/generate`, {
      body: { version: 1, data: {} },
    });
    expect(pdf.status).toBe(200);
    expect(await latin1(pdf)).toContain('NotoSans-Regular');

    // Files only from the library's own host; unknown families are 404.
    const elsewhere = await ann.call(`${ws(ann)}/fonts/library`, { body: { family: 'Elsewhere' } });
    expect(elsewhere.status).toBe(422);
    expect(await json(elsewhere)).toMatchObject({ details: { code: 'font_not_found' } });
    expect((await ann.call(`${ws(ann)}/fonts/library`, { body: { family: 'Nope' } })).status).toBe(
      404,
    );
  });

  it('keeps brand fonts for the workspace, set by admins only', async () => {
    const ann = await signUp('Ann');
    expect((await json(await ann.call(`${ws(ann)}/fonts`))).brand).toEqual([]);
    const set = await ann.call(`${ws(ann)}/fonts/brand`, {
      method: 'PUT',
      body: { families: ['Brand Sans', ' Noto Serif ', 'Brand Sans'] },
    });
    expect(set.status).toBe(200);
    expect(await json(set)).toEqual({ families: ['Brand Sans', 'Noto Serif'] });
    expect((await json(await ann.call(`${ws(ann)}/fonts`))).brand).toEqual([
      'Brand Sans',
      'Noto Serif',
    ]);
    const ed = await signUp('Ed');
    await addMember(ann, ed, 'editor');
    const asEditor = { ...ed, workspaceId: ann.workspaceId };
    expect((await json(await asEditor.call(`${ws(asEditor)}/fonts`))).brand).toEqual([
      'Brand Sans',
      'Noto Serif',
    ]);
    expect(
      (
        await asEditor.call(`${ws(asEditor)}/fonts/brand`, {
          method: 'PUT',
          body: { families: [] },
        })
      ).status,
    ).toBe(403);
    // Another workspace has its own.
    const bob = await signUp('Bob');
    expect((await json(await bob.call(`${ws(bob)}/fonts`))).brand).toEqual([]);
  });
});
