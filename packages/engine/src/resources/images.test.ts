import { describe, expect, test } from 'bun:test';
import { join } from 'node:path';
import { type Block, build, type ImageSource, type JsonValue } from '@pageloom/core';
import type { BlockPlugin, PluginRegistry, StoredBlock } from '../contracts/plugin';
import { generatePdf, layoutDocument } from '../render/document';
import { assetOf } from '../resolve/asset';
import { createDocumentImages, MOST_IMAGES } from './images';
import { createMemoryResources } from './memory';

const word = (v: number) => [v >>> 24, (v >>> 16) & 255, (v >>> 8) & 255, v & 255];
const chunk = (name: string, body: ArrayLike<number>) => [
  ...word(body.length),
  ...Array.from(name, (c) => c.charCodeAt(0)),
  ...Array.from(body),
  ...word(0),
];
/** Bytes in the zlib form a PNG holds. */
const packed = async (data: Uint8Array) => {
  const stream = new Blob([data.slice()]).stream().pipeThrough(new CompressionStream('deflate'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
};

/** A grey PNG of the size given, with `raw` as its rows if they are to be wrong. */
const png = async (width: number, height: number, raw = new Uint8Array(height * (width + 1))) =>
  Uint8Array.from([
    ...[0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a],
    ...chunk('IHDR', [...word(width), ...word(height), 8, 0, 0, 0, 0]),
    ...chunk('IDAT', await packed(raw)),
    ...chunk('IEND', []),
  ]);

type Shown = StoredBlock & { source: ImageSource };

// The least a plugin that shows an image does.
const picture: BlockPlugin<Shown, { assetId: string }> = {
  apiVersion: 1,
  type: 'image',
  version: 1,
  schema: {} as never,
  defaults: { source: { kind: 'asset', assetId: '' } } as never,
  validate: () => [],
  dataPaths: () => [],
  resources: (block, _, values) => [
    { kind: 'image', source: assetOf(block.source, values, block.id) },
  ],
  measure: () => ({ min: 0, max: 0 }),
  layout(block, { resources, values }) {
    const { assetId, width, height } = resources.image(assetOf(block.source, values, block.id));
    return {
      id: block.id,
      type: 'image',
      kind: 'atomic',
      x: 0,
      y: 0,
      width,
      height,
      content: { assetId },
      children: [],
      breaks: [],
      keep: {},
      source: { blockId: block.id, path: block.id },
    };
  },
  draw({ content, width, height }, { origin, emit }) {
    if (content) emit({ op: 'image', assetId: content.assetId, ...origin, width, height });
  },
  tags: () => 'Figure',
};
const plugins: PluginRegistry = { get: () => picture as unknown as BlockPlugin<StoredBlock> };

const resources = await createMemoryResources(
  [],
  [
    { id: 'logo', data: await png(20, 10) },
    { id: 'other', data: await png(30, 10) },
    { id: 'text', data: new TextEncoder().encode('<svg/>') },
    { id: 'cut', data: (await png(4, 4)).subarray(0, 20) },
    { id: 'hollow', data: await png(4, 4, new Uint8Array(3)) },
  ],
);

const image = (source: unknown, id = 'i') => ({ id, t: 'image', source }) as never as Block;
const asset = (assetId: string, id = 'i') => image({ kind: 'asset', assetId }, id);

const template = (body: Block[], settings: object = {}) =>
  build.template([build.section(body, settings as never)], {
    fonts: [{ id: 'body', family: 'None', source: 'builtin' }],
  });
const lay = (body: Block[], data: JsonValue = {}, settings: object = {}) =>
  layoutDocument(template(body, settings), data, { plugins, resources });
const shown = ({ displayLists }: Awaited<ReturnType<typeof lay>>) =>
  displayLists.flatMap((list) =>
    list.commands.flatMap((c) => (c.op === 'image' ? [c.assetId] : [])),
  );
const fails = (code: string, path = 'i') => ({
  errors: [expect.objectContaining({ code, path })],
});

describe('images of a document', () => {
  test('are loaded once each, wherever they are shown, and given to the writer', async () => {
    const header = { default: [asset('logo', 'h')] };
    const result = await lay([asset('logo', 'a'), asset('other', 'b')], {}, { header });
    expect(shown(result)).toEqual(['logo', 'logo', 'other']);
    expect(result.images.map((file) => file.id)).toEqual(['logo', 'other']);
    const box = result.pages[0]?.content[0]?.box;
    expect([box?.width, box?.height]).toEqual([20, 10]);
  });

  test('can be named by the data, for each item of a repeat its own', async () => {
    const rows = {
      id: 'r',
      t: 'repeat',
      binding: 'rows',
      children: [image({ kind: 'binding', path: 'picture' })],
    } as never as Block;
    const data = { rows: [{ picture: 'asset:other' }, { picture: 'asset:logo' }] };
    expect(shown(await lay([rows], data))).toEqual(['other', 'logo']);
  });

  test('refuse what is not an asset, without repeating it', async () => {
    const bound = image({ kind: 'binding', path: 'p' });
    for (const p of ['asset:', 'data:image/png;base64,SECRET', 'https://example.com/a.png']) {
      const failure = lay([bound], { p });
      await expect(failure).rejects.toMatchObject(fails('render.unsupported'));
      await expect(failure).rejects.not.toThrow('SECRET');
    }
    const web = image({ kind: 'url', url: 'https://example.com/a.png' });
    await expect(lay([web])).rejects.toMatchObject(fails('render.unsupported'));
  });

  test('say which block asked for a file that is missing or cannot be used', async () => {
    for (const [id, code] of [
      ['nothing', 'image.not_found'],
      ['text', 'image.unsupported'],
      ['cut', 'image.corrupt'],
    ] as const) {
      await expect(lay([asset(id)])).rejects.toMatchObject(fails(code));
    }
  });

  test('count a file once however many IDs name it, and hold its bytes once', async () => {
    const data = await png(20, 10);
    const twins = await createMemoryResources(
      [],
      ['a', 'b', 'c'].map((id) => ({ id, data: data.slice() })),
    );
    const images = createDocumentImages({ ...MOST_IMAGES, pixels: 200, totalBytes: data.length });
    for (const assetId of ['a', 'b', 'c']) images.request({ kind: 'asset', assetId }, 'i');
    await images.load(twins);
    expect(new Set(images.files().map((file) => file.data)).size).toBe(1);
  });

  test('take only short, plain IDs from the data', async () => {
    const bound = image({ kind: 'binding', path: 'p' });
    for (const id of ['a'.repeat(257), 'a/b', 'a b', 'é', '\ud800']) {
      await expect(lay([bound], { p: `asset:${id}` })).rejects.toThrow('asset ID has at most');
    }
    await expect(lay([bound], { p: `asset:${'a'.repeat(256)}` })).rejects.toMatchObject(
      fails('image.not_found'),
    );
  });

  test('are listed for each page that shows them', async () => {
    const result = await lay([asset('logo', 'a'), asset('logo', 'b'), asset('other', 'c')]);
    expect(result.displayLists[0]?.resources.images).toEqual(['logo', 'other']);
  });

  test('are limited in number, in pixels together and in bytes each', async () => {
    const load = async (most: Partial<typeof MOST_IMAGES>, ids: string[]) => {
      const images = createDocumentImages({ ...MOST_IMAGES, ...most });
      for (const assetId of ids) images.request({ kind: 'asset', assetId }, 'i');
      await images.load(resources);
    };
    await expect(load({ distinct: 1 }, ['logo', 'logo'])).resolves.toBeUndefined();
    await expect(load({ distinct: 1 }, ['logo', 'other'])).rejects.toThrow('different images');
    await expect(load({ pixels: 500 }, ['logo', 'other'])).resolves.toBeUndefined();
    await expect(load({ pixels: 499 }, ['logo', 'other'])).rejects.toThrow('together');
    await expect(load({ fileBytes: 10 }, ['logo'])).rejects.toThrow('file is too large');
    await expect(load({ totalBytes: 100 }, ['logo', 'other'])).rejects.toThrow('bytes together');
  });

  test('are held once in the PDF, however many pages show them', async () => {
    const body = Array.from(
      { length: 50 },
      (_, i) => ({ ...(asset('logo', `p${i}`) as object), breakBefore: 'page' }) as never as Block,
    );
    const harfbuzz = Bun.resolveSync('harfbuzzjs', import.meta.dir);
    const subsetter = await Bun.file(join(harfbuzz, '../harfbuzz-subset.wasm')).bytes();
    const options = { plugins, resources, subsetter };
    const pdf = new TextDecoder('latin1').decode(await generatePdf(template(body), {}, options));
    expect(pdf.match(/\/Type \/Page /g)).toHaveLength(50);
    expect(pdf.match(/\/Subtype \/Image/g)).toHaveLength(1);
    // Only decoding finds this one out, and it still has a code.
    const hollow = generatePdf(template([asset('hollow')]), {}, options);
    await expect(hollow).rejects.toMatchObject({
      errors: [expect.objectContaining({ code: 'image.corrupt', path: 'i' })],
    });
    await expect(hollow).rejects.not.toThrow('(hollow)');
  });
});
