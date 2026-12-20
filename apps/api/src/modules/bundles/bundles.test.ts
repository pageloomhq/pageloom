// Template bundles (build item 5.13a, adr/0192): export a template with its pictures and fonts,
// import it into another workspace (files stored and checked again, asset IDs renamed), and refuse
// bundles that are broken, too large once unpacked or do not match their checksums.
import { describe, expect, it } from 'bun:test';
import { build } from '@pageloom/core';
import { strToU8, unzipSync, zipSync } from 'fflate';
import { hasDatabase } from '../../../test/env';
import { json, type Session, signUp, startApp } from '../../../test/helpers';

const ws = (s: Session) => `/v1/workspaces/${s.workspaceId}`;
const corpus = new URL('../../../../worker/test-files/assets/', import.meta.url);
const fontDir = new URL('../../../../../assets/fonts/', import.meta.url);

async function upload(s: Session, path: string, name: string, family?: string) {
  const form = new FormData();
  const folder = path === 'fonts' ? fontDir : corpus;
  form.append('file', new File([await Bun.file(new URL(name, folder)).arrayBuffer()], name));
  if (family) form.append('family', family);
  const response = await fetch(`${startApp()}${ws(s)}/${path}`, {
    method: 'POST',
    headers: { cookie: s.cookie, origin: startApp() },
    body: form,
  });
  expect(response.status).toBe(201);
  return json(response);
}

const base64 = (bytes: Uint8Array) => Buffer.from(bytes).toString('base64');
const imported = (s: Session, bytes: Uint8Array) =>
  s.call(`${ws(s)}/templates/import`, {
    body: { name: 'Moved', format: 'bundle', source: base64(bytes) },
  });

describe.skipIf(!hasDatabase)('template bundles', () => {
  it('exports a template with its picture and font and imports it elsewhere', async () => {
    const ann = await signUp('Ann');
    const picture = await upload(ann, 'assets', 'transparent.png');
    await upload(ann, 'fonts', 'NotoSans-Bold.ttf', 'Brand Sans');
    const template = build.template(
      [
        build.section([
          build.paragraph('Hello'),
          build.image({ kind: 'asset', assetId: picture.id }, { alt: 'Logo' }),
        ]),
      ],
      { fonts: [{ id: 'body', family: 'Brand Sans', source: 'upload' }] },
    );
    const created = await json(
      await ann.call(`${ws(ann)}/templates`, { body: { name: 'Invoice: May', template } }),
    );
    const response = await ann.call(`${ws(ann)}/templates/${created.id}/export`);
    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toBe('application/zip');
    expect(response.headers.get('content-disposition')).toBe(
      'attachment; filename="Invoice May-draft.pageloom.zip"',
    );
    const zip = new Uint8Array(await response.arrayBuffer());
    const files = unzipSync(zip);
    const manifest = JSON.parse(new TextDecoder().decode(files['manifest.json']));
    expect(manifest).toMatchObject({
      format: 'pageloom-bundle',
      version: 1,
      name: 'Invoice: May',
      templateVersion: null,
      assets: [{ id: picture.id, name: 'transparent.png' }],
      fonts: [{ family: 'Brand Sans', weight: 700, style: 'normal' }],
    });
    expect(Object.keys(files).sort()).toEqual(
      [
        'manifest.json',
        'template.json',
        `assets/${manifest.assets[0].sha256}`,
        `fonts/${manifest.fonts[0].sha256}`,
      ].sort(),
    );
    // The same template exports to the same bytes.
    const again = await ann.call(`${ws(ann)}/templates/${created.id}/export`);
    expect(new Uint8Array(await again.arrayBuffer())).toEqual(zip);

    const bob = await signUp('Bob');
    const result = await imported(bob, zip);
    expect(result.status).toBe(201);
    const moved = await json(result);
    expect(moved.name).toBe('Moved');
    expect(moved.report.warnings).toEqual([]);
    expect(moved.report.assets).toHaveLength(2);
    const image = JSON.stringify(moved.draft);
    expect(image).not.toContain(picture.id);
    const assets = await json(await bob.call(`${ws(bob)}/assets?kind=image`));
    expect(assets.assets).toHaveLength(1);
    expect(image).toContain(assets.assets[0].id);
    const fonts = await json(await bob.call(`${ws(bob)}/fonts`));
    expect(fonts.families.map((f: { family: string }) => f.family)).toEqual(['Brand Sans']);
    // It renders in Bob's workspace with the moved files.
    expect(
      (await bob.call(`${ws(bob)}/templates/${moved.id}/publish`, { method: 'POST' })).status,
    ).toBe(201);
    const pdf = await bob.call(`${ws(bob)}/templates/${moved.id}/generate`, {
      body: { version: 1, data: {} },
    });
    expect(pdf.status).toBe(200);
    // Strangers cannot export Ann's template.
    expect((await bob.call(`${ws(ann)}/templates/${created.id}/export`)).status).toBe(404);
  });

  it('exports a published version', async () => {
    const ann = await signUp('Ann');
    const created = await json(await ann.call(`${ws(ann)}/templates`, { body: { name: 'V' } }));
    expect(
      (await ann.call(`${ws(ann)}/templates/${created.id}/publish`, { method: 'POST' })).status,
    ).toBe(201);
    const response = await ann.call(`${ws(ann)}/templates/${created.id}/export?version=1`);
    expect(response.status).toBe(200);
    const files = unzipSync(new Uint8Array(await response.arrayBuffer()));
    expect(JSON.parse(new TextDecoder().decode(files['manifest.json'])).templateVersion).toBe(1);
    expect((await ann.call(`${ws(ann)}/templates/${created.id}/export?version=9`)).status).toBe(
      404,
    );
  });

  it('refuses broken bundles and lists why', async () => {
    const ann = await signUp('Ann');
    const code = async (bytes: Uint8Array) => {
      const response = await imported(ann, bytes);
      expect(response.status).toBe(422);
      return (await json(response)).details.errors[0].code;
    };
    expect(await code(strToU8('not a zip'))).toBe('bundle.invalid');
    const manifest = (extra: object) =>
      strToU8(
        JSON.stringify({
          format: 'pageloom-bundle',
          version: 1,
          name: 'X',
          templateVersion: null,
          assets: [],
          fonts: [],
          ...extra,
        }),
      );
    const template = strToU8(JSON.stringify(build.template([build.section([])])));
    expect(
      await code(zipSync({ 'manifest.json': manifest({ version: 2 }), 'template.json': template })),
    ).toBe('bundle.version');
    const hash = 'a'.repeat(64);
    expect(
      await code(
        zipSync({
          'manifest.json': manifest({ assets: [{ id: 'x', name: 'x.png', sha256: hash }] }),
          'template.json': template,
        }),
      ),
    ).toBe('bundle.missing_file');
    expect(
      await code(
        zipSync({
          'manifest.json': manifest({ assets: [{ id: 'x', name: 'x.png', sha256: hash }] }),
          'template.json': template,
          [`assets/${hash}`]: strToU8('other bytes'),
        }),
      ),
    ).toBe('bundle.checksum');
    // A file that inflates past the limit is refused before it is inflated.
    expect(
      await code(
        zipSync({
          'manifest.json': manifest({}),
          'template.json': template,
          big: [new Uint8Array(31 * 1024 * 1024), { level: 9 }],
        }),
      ),
    ).toBe('bundle.too_large');
    // A bundle whose template is not valid is refused like any new template.
    const bad = await imported(
      ann,
      zipSync({ 'manifest.json': manifest({}), 'template.json': strToU8('{"sections":7}') }),
    );
    expect(bad.status).toBe(422);
  });
});
