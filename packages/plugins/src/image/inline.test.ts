import { describe, expect, test } from 'bun:test';
import { type Block, build, type Run } from '@pageloom/core';
import type { DisplayCommand } from '@pageloom/display-list';
import { createMemoryResources, layoutDocument } from '@pageloom/engine';
import { builtinPlugins } from '../registry';

/** A grey PNG of the size given. */
async function png(width: number, height: number): Promise<Uint8Array> {
  const word = (v: number) => [v >>> 24, (v >>> 16) & 255, (v >>> 8) & 255, v & 255];
  const chunk = (name: string, body: ArrayLike<number>) => [
    ...word(body.length),
    ...Array.from(name, (c) => c.charCodeAt(0)),
    ...Array.from(body),
    ...word(0),
  ];
  const raw = new Blob([new Uint8Array(height * (width + 1))]);
  const packed = raw.stream().pipeThrough(new CompressionStream('deflate'));
  return Uint8Array.from([
    ...[0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a],
    ...chunk('IHDR', [...word(width), ...word(height), 8, 0, 0, 0, 0]),
    ...chunk('IDAT', new Uint8Array(await new Response(packed).arrayBuffer())),
    ...chunk('IEND', []),
  ]);
}

const files = ['NotoSans-Regular.ttf'];
const assets = `${import.meta.dir}/../../../../assets/fonts`;
const resources = await createMemoryResources(
  await Promise.all(
    files.map(async (file) => ({
      id: 'latin',
      family: 'Noto Sans',
      weight: 400,
      style: 'normal' as const,
      scripts: ['Latn' as const],
      data: await Bun.file(`${assets}/${file}`).bytes(),
    })),
  ),
  [
    { id: 'logo', data: await png(200, 100) },
    { id: 'tall', data: await png(10, 100) },
    { id: 'thin', data: await png(1, 16_000) },
  ],
);

const text = (value: string): Run => ({ r: 'text', text: value });
const picture = (assetId: string, height: number): Run => ({
  r: 'image',
  source: { kind: 'asset', assetId },
  height,
});
const bound = (path: string, height: number): Run => ({
  r: 'image',
  source: { kind: 'binding', path },
  height,
});
const paragraph = (runs: Run[], id = 'p') => ({ id, t: 'paragraph', runs }) as never as Block;

const lay = async (body: Block[], data = {}) => {
  const template = build.template(
    [
      build.section(body, {
        page: {
          size: { width: 220, height: 400 },
          margins: { top: 10, right: 10, bottom: 10, left: 10 },
        },
      } as never),
    ],
    { fonts: [{ id: 'body', family: 'Noto Sans', source: 'builtin' }] },
  );
  const result = await layoutDocument(template, data, { plugins: builtinPlugins, resources });
  const images = result.displayLists.flatMap((list) =>
    list.commands.filter((c): c is Extract<DisplayCommand, { op: 'image' }> => c.op === 'image'),
  );
  return { result, images };
};

describe('a picture in a line of text', () => {
  test('is as high as asked and as wide as its shape gives, on the line', async () => {
    const { images, result } = await lay([
      paragraph([text('Logo '), picture('logo', 12), text(' in text.')]),
    ]);
    expect(images).toHaveLength(1);
    // 200 by 100 pixels, 12 pt high: 24 wide.
    expect(images[0]).toMatchObject({ assetId: 'logo', width: 24, height: 12 });
    expect(result.displayLists[0]?.resources.images).toEqual(['logo']);
    const box = result.pages[0]?.content[0]?.box;
    const [line] = box?.lines ?? [];
    // On the baseline of the line, in the page's place for the paragraph.
    expect(images[0]?.y).toBeCloseTo(10 + (line?.baseline ?? 0) - 12, 6);
  });

  test('is named by the data, for each item of a repeat', async () => {
    const rows = {
      id: 'r',
      t: 'repeat',
      binding: 'rows',
      children: [paragraph([text('x '), bound('p', 10)])],
    } as never as Block;
    const data = { rows: [{ p: 'asset:tall' }, { p: 'asset:logo' }] };
    const { images } = await lay([rows], data);
    expect(images.map((image) => image.assetId)).toEqual(['tall', 'logo']);
    expect(images.map((image) => image.width)).toEqual([1, 20]);
  });

  test('is shifted with the cell of a table that holds it', async () => {
    const table = {
      id: 't',
      t: 'table',
      binding: 'rows',
      columns: [{ header: [text('A '), picture('logo', 10)], path: 'a' }],
    } as never as Block;
    const plain = await lay([paragraph([text('A '), picture('logo', 10)])]);
    const cell = await lay([table], { rows: [] });
    expect(cell.images[0]?.x).toBeGreaterThan(plain.images[0]?.x ?? 0);
  });

  test('makes its line taller, and wraps to the next line when it does not fit', async () => {
    const short = await lay([paragraph([text('Words in a sentence')])]);
    const tall = await lay([paragraph([text('Words '), picture('logo', 40), text(' end')])]);
    const height = (box?: { height: number }) => box?.height ?? 0;
    expect(height(tall.result.pages[0]?.content[0]?.box)).toBeGreaterThan(40);
    expect(height(short.result.pages[0]?.content[0]?.box)).toBeLessThan(20);
    const many = Array.from({ length: 12 }, () => picture('logo', 12));
    const { images } = await lay([paragraph(many)]);
    // A line of 200 pt holds eight of 24 pt, and the rest go below.
    expect(new Set(images.map((image) => image.y)).size).toBe(2);
  });

  test('is shown on every page by a header, and in a key-value list', async () => {
    const pages = Array.from({ length: 3 }, (_, i) => ({
      ...(paragraph([text('x')], `q${i}`) as object),
      breakBefore: 'page',
    })) as never as Block[];
    const header = { default: [paragraph([text('H '), picture('logo', 10)], 'h')] };
    const template = build.template([build.section(pages, { header } as never)], {
      fonts: [{ id: 'body', family: 'Noto Sans', source: 'builtin' }],
    });
    const result = await layoutDocument(template, {}, { plugins: builtinPlugins, resources });
    const counts = result.displayLists.map(
      (list) => list.commands.filter((c) => c.op === 'image').length,
    );
    expect(counts).toEqual([1, 1, 1]);
    const list = {
      id: 'k',
      t: 'keyValue',
      layout: 'columns',
      items: [{ label: [text('Mark ')], value: [picture('logo', 10), text(' done')] }],
    } as never as Block;
    const { images } = await lay([list]);
    expect(images).toHaveLength(1);
    expect(images[0]).toMatchObject({ assetId: 'logo', width: 20, height: 10 });
  });

  test('is reported as a use of the data that names it', async () => {
    const block = paragraph([text('x'), bound('badge', 10)]);
    const plugin = builtinPlugins.get('paragraph');
    expect(plugin?.dataPaths(block as never)).toEqual(['badge']);
  });

  test('is refused where it would be too thin to draw', async () => {
    await expect(lay([paragraph([picture('thin', 1)])])).rejects.toThrow('too small to draw');
  });

  test('is refused where it is too wide, or too many for a paragraph', async () => {
    await expect(lay([paragraph([picture('logo', 300)])])).rejects.toThrow('picture is wider');
    const many = Array.from({ length: 201 }, () => picture('logo', 1));
    await expect(lay([paragraph(many)])).rejects.toMatchObject({
      errors: [expect.objectContaining({ code: 'image.too_large', path: 'p' })],
    });
    await expect(lay([paragraph([picture('nothing', 10)])])).rejects.toMatchObject({
      errors: [expect.objectContaining({ code: 'image.not_found' })],
    });
  });
});
