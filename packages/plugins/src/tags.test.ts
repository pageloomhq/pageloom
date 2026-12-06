import { describe, expect, test } from 'bun:test';
import { type Block, build } from '@pageloom/core';
import type { DisplayCommand } from '@pageloom/display-list';
import { createMemoryResources, layoutDocument } from '@pageloom/engine';
import { builtinPlugins } from './registry';
import { render } from './testing';

/** A grey PNG of 20 by 10 pixels. */
async function png(): Promise<Uint8Array> {
  const word = (v: number) => [v >>> 24, (v >>> 16) & 255, (v >>> 8) & 255, v & 255];
  const chunk = (name: string, body: ArrayLike<number>) => [
    ...word(body.length),
    ...Array.from(name, (c) => c.charCodeAt(0)),
    ...Array.from(body),
    ...word(0),
  ];
  const packed = new Blob([new Uint8Array(10 * 21)])
    .stream()
    .pipeThrough(new CompressionStream('deflate'));
  return Uint8Array.from([
    ...[0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a],
    ...chunk('IHDR', [...word(20), ...word(10), 8, 0, 0, 0, 0]),
    ...chunk('IDAT', new Uint8Array(await new Response(packed).arrayBuffer())),
    ...chunk('IEND', []),
  ]);
}

const fonts = ['NotoSans-Regular.ttf'];
const assets = `${import.meta.dir}/../../../assets/fonts`;
const withImages = await createMemoryResources(
  await Promise.all(
    fonts.map(async (file) => ({
      id: 'latin',
      family: 'Noto Sans',
      weight: 400,
      style: 'normal' as const,
      scripts: ['Latn' as const],
      data: await Bun.file(`${assets}/${file}`).bytes(),
    })),
  ),
  [{ id: 'logo', data: await png() }],
);
const renderWithImages = (body: Block[]) =>
  layoutDocument(
    build.template([build.section(body)], {
      fonts: [{ id: 'body', family: 'Noto Sans', source: 'builtin' }],
    }),
    {},
    { plugins: builtinPlugins, resources: withImages },
  );

const outline = (commands: readonly DisplayCommand[]) =>
  commands.flatMap((c) =>
    c.op === 'beginTag'
      ? [`<${c.role}>`]
      : c.op === 'endTag'
        ? ['</>']
        : c.op === 'path'
          ? ['path']
          : c.op === 'text'
            ? ['text']
            : [],
  );

describe('tags of the blocks', () => {
  test('mark the background and border of a container as an artifact, and not its content', async () => {
    const stack = {
      id: 's',
      t: 'stack',
      background: { kind: 'solid', color: '#eeeeee' },
      border: { top: { width: 1, paint: { kind: 'solid', color: '#000000' } } },
      children: [build.paragraph('Words', { id: 'p' })],
    } as never as Block;
    const result = await render([stack]);
    expect(outline(result.displayLists[0]?.commands ?? [])).toEqual([
      '<Div>',
      '<Artifact>',
      'path',
      'path',
      '</>',
      '<P>',
      'text',
      '</>',
      '</>',
    ]);
  });

  test('mark a rule and a shape as artifacts too, and a page of nothing as no tag at all', async () => {
    const rule = { id: 'r', t: 'horizontalRule' } as never as Block;
    const result = await render([rule]);
    expect(outline(result.displayLists[0]?.commands ?? [])).toEqual(['<Artifact>', 'path', '</>']);
    const empty = await render([]);
    expect(outline(empty.displayLists[0]?.commands ?? [])).toEqual([]);
  });

  test('give a table its rows and its cells, the header cells as headings of their columns', async () => {
    const table = {
      id: 't',
      t: 'table',
      binding: 'rows',
      columns: [
        { header: [{ r: 'text', text: 'Item' }], path: 'item' },
        { header: [{ r: 'text', text: 'Amount' }], path: 'amount', align: 'end' },
      ],
    } as never as Block;
    const rows = [
      { item: 'Pen', amount: 2 },
      { item: '', amount: 3 },
    ];
    const result = await render([table], { rows });
    // The backgrounds and borders of the boxes are artifacts, and left out here.
    const tags = (result.displayLists[0]?.commands ?? []).flatMap((c) =>
      c.op === 'beginTag' && c.role !== 'Artifact'
        ? [c.scope ? `${c.role}:${c.scope}` : c.role]
        : [],
    );
    expect(tags).toEqual([
      'Table',
      'TR',
      'TH:Column',
      'TH:Column',
      'TR',
      'TD',
      'TD',
      'TR',
      'TD',
      'TD',
    ]);
  });

  test('read a header repeated on the next page as an artifact', async () => {
    const table = {
      id: 't',
      t: 'table',
      binding: 'rows',
      columns: [{ header: [{ r: 'text', text: 'Item' }], path: 'item' }],
    } as never as Block;
    const rows = Array.from({ length: 40 }, (_, i) => ({ item: `Row ${i}` }));
    const result = await render([table], { rows }, 200);
    expect(result.displayLists.length).toBeGreaterThan(1);
    const second = (result.displayLists[1]?.commands ?? []).filter((c) => c.op === 'beginTag');
    // The header comes again, in an artifact, and the cells that follow are not headings.
    expect(second.map((c) => c.role).slice(0, 2)).toEqual(['Artifact', 'Table']);
    expect(second.filter((c) => c.role === 'TH')).toHaveLength(0);
  });

  test('describe a picture by its alt text, and skip one with none as decoration', async () => {
    const image = (id: string, extra: object = {}) =>
      ({ id, t: 'image', source: { kind: 'asset', assetId: 'logo' }, ...extra }) as never as Block;
    const result = await renderWithImages([
      image('a', { alt: 'Company logo' }),
      image('b'),
      image('c', { alt: '  ' }),
    ]);
    const tags = (result.displayLists[0]?.commands ?? []).flatMap((c) =>
      c.op === 'beginTag' ? [[c.role, c.alt]] : [],
    );
    expect(tags).toEqual([
      ['Figure', 'Company logo'],
      ['Artifact', undefined],
      ['Artifact', undefined],
    ]);
  });

  test('describe a code as what it is, or as its alt text, and never by its value', async () => {
    const code = (t: string, extra: object = {}) =>
      ({ id: t + (extra as { id?: string }).id, t, value: 'SECRET', ...extra }) as never as Block;
    const result = await render([
      code('qr'),
      code('qr', { alt: 'Pay online', id: 'x' }),
      { id: 'b', t: 'barcode', symbology: 'aztec', value: 'SECRET' } as never as Block,
    ]);
    const alts = (result.displayLists[0]?.commands ?? []).flatMap((c) =>
      c.op === 'beginTag' ? [c.alt] : [],
    );
    expect(alts).toEqual(['QR code', 'Pay online', 'Barcode']);
  });

  test('leave a picture inside a line as decoration, its own to skip', async () => {
    const paragraph = {
      id: 'p',
      t: 'paragraph',
      runs: [
        { r: 'text', text: 'Mark ' },
        { r: 'image', source: { kind: 'asset', assetId: 'logo' }, height: 10 },
      ],
    } as never as Block;
    const result = await renderWithImages([paragraph]);
    expect(outline(result.displayLists[0]?.commands ?? [])).toEqual([
      '<P>',
      'text',
      '<Artifact>',
      '</>',
      '</>',
    ]);
  });

  test('refuse a description that the file could not hold, naming the block', async () => {
    const own: Record<string, object> = {
      qr: { value: 'v' },
      barcode: { value: 'v', symbology: 'aztec' },
      image: { source: { kind: 'asset', assetId: 'logo' } },
    };
    const withAlt = (t: string, alt: string) => ({ id: 'x', t, ...own[t], alt }) as never as Block;
    for (const t of ['qr', 'barcode', 'image']) {
      for (const alt of ['a\ud800b', 'a\u0001b', 'x'.repeat(4097)]) {
        await expect(renderWithImages([withAlt(t, alt)])).rejects.toMatchObject({
          errors: [expect.objectContaining({ path: 'x.alt' })],
        });
      }
      await expect(
        renderWithImages([withAlt(t, 'A\tdescription\nof two lines')]),
      ).resolves.toBeDefined();
    }
  });
});
