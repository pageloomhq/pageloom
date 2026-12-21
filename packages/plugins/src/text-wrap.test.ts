// Text wrap (adr/0219): paragraphs after a picture set at one side wrap beside it until its bottom.
import { describe, expect, test } from 'bun:test';
import { type Block, build } from '@pageloom/core';
import type { GlyphRun } from '@pageloom/display-list';
import { createMemoryResources, type LaidOutDocument, layoutDocument } from '@pageloom/engine';
import { builtinPlugins } from './registry';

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

const resources = await createMemoryResources(
  [
    {
      id: 'latin',
      family: 'Noto Sans',
      weight: 400,
      style: 'normal' as const,
      scripts: ['Latn' as const],
      data: await Bun.file(`${import.meta.dir}/../../../assets/fonts/NotoSans-Regular.ttf`).bytes(),
    },
  ],
  [{ id: 'logo', data: await png() }],
);

const MARGIN = 20;
const WIDTH = 400;
const render = (body: Block[], height = 600) =>
  layoutDocument(
    build.template(
      [
        build.section(body, {
          page: {
            size: { width: WIDTH, height },
            margins: { top: MARGIN, right: MARGIN, bottom: MARGIN, left: MARGIN },
          },
        }),
      ],
      { fonts: [{ id: 'body', family: 'Noto Sans', source: 'builtin' }] },
    ),
    {},
    { plugins: builtinPlugins, resources },
  );

const runsOf = ({ displayLists }: LaidOutDocument, page = 0): GlyphRun[] =>
  displayLists[page]?.commands.flatMap((c) => (c.op === 'text' ? [c.run] : [])) ?? [];

const words = 'The quiet printer set every line with care and patience, page after page. '.repeat(
  6,
);
const para = (id: string, text = words, extra: object = {}) =>
  build.paragraph([build.text(text)], { id, ...extra } as never) as Block;
// 80 points wide and so 40 tall: with the gap of 8, lines starting within 48 points wrap.
const picture = (side: 'left' | 'right', extra: object = {}) =>
  ({
    id: 'img',
    t: 'image',
    source: { kind: 'asset', assetId: 'logo' },
    width: 80,
    wrap: { side },
    ...extra,
  }) as never as Block;

/** Each line's first x and baseline, from the top of the content. */
const lines = (doc: LaidOutDocument) => {
  const found = new Map<number, { left: number; right: number }>();
  for (const run of runsOf(doc)) {
    const y = Math.round(run.y[0] ?? 0);
    const left = run.x[0] ?? 0;
    const right = (run.x.at(-1) ?? 0) + 8;
    const was = found.get(y);
    found.set(y, {
      left: Math.min(was?.left ?? left, left),
      right: Math.max(was?.right ?? right, right),
    });
  }
  return [...found.entries()].sort((a, b) => a[0] - b[0]);
};

describe('text wrap', () => {
  test('lines beside a picture on the left start after it, and those below at the margin', async () => {
    const doc = await render([picture('left'), para('p')]);
    const found = lines(doc);
    const beside = found.filter(([y]) => y < MARGIN + 48);
    const below = found.filter(([y]) => y > MARGIN + 48 + 12);
    expect(beside.length).toBeGreaterThanOrEqual(2);
    for (const [, { left }] of beside) expect(left).toBeGreaterThanOrEqual(MARGIN + 88 - 0.5);
    for (const [, { left }] of below) expect(left).toBeCloseTo(MARGIN, 0);
    // The picture is drawn at the left margin.
    const image = doc.displayLists[0]?.commands.find((c) => c.op === 'image');
    expect(image && 'x' in image ? image.x : -1).toBeCloseTo(MARGIN, 0);
  });

  test('lines beside a picture on the right end before it', async () => {
    const doc = await render([picture('right'), para('p')]);
    const found = lines(doc);
    const beside = found.filter(([y]) => y < MARGIN + 48);
    expect(beside.length).toBeGreaterThanOrEqual(2);
    for (const [, { left, right }] of beside) {
      expect(left).toBeCloseTo(MARGIN, 0);
      expect(right).toBeLessThanOrEqual(WIDTH - MARGIN - 88 + 8);
    }
  });

  test('a short paragraph and the one after it both wrap', async () => {
    const doc = await render([picture('left'), para('a', 'Short.'), para('b')]);
    const starts = lines(doc).filter(([y]) => y < MARGIN + 48);
    expect(starts.length).toBeGreaterThanOrEqual(2);
    for (const [, { left }] of starts) expect(left).toBeGreaterThanOrEqual(MARGIN + 88 - 0.5);
  });

  test('needs a width, and keeps the picture with the lines beside it on one page', async () => {
    const { width: _, ...noWidth } = picture('left') as Block & { width?: number };
    await expect(render([noWidth as Block, para('p')])).rejects.toThrow('sets its width');
    // Room for the picture but not for it with the lines beside it: both move to the next page.
    const filler = para('f', 'Filler words. '.repeat(40));
    const doc = await render([filler, picture('left'), para('p', 'Beside it. '.repeat(12))], 200);
    const at = doc.pages.findIndex((page) => page.content.some(({ box }) => box.id === 'img.wrap'));
    expect(at).toBe(1);
    const group = doc.pages[at]?.content.find(({ box }) => box.id === 'img.wrap')?.box;
    expect(group?.children.map((child) => child.source.blockId)).toEqual(['img', 'p']);
  });

  test('text in a canvas frame wraps around an item marked to wrap, above, beside and below', async () => {
    const rect = {
      id: 'r',
      t: 'shape',
      kind: 'rect',
      fill: { kind: 'solid', color: '#cccccc' },
    } as never as Block;
    const canvas = {
      id: 'c',
      t: 'canvas',
      height: 300,
      children: [
        { frame: { x: 0, y: 40, w: 100, h: 60 }, block: rect, textWrap: {} },
        { frame: { x: 0, y: 0, w: 360, h: 280 }, block: para('p') },
      ],
    } as never as Block;
    const found = lines(await render([canvas]));
    // The band is 8 points around the rectangle: from 32 to 108 below the canvas top.
    const inBand = (y: number) => y - MARGIN > 32 + 4 && y - MARGIN < 108;
    const beside = found.filter(([y]) => inBand(y));
    const outside = found.filter(([y]) => y - MARGIN < 28 || y - MARGIN > 108 + 16);
    expect(beside.length).toBeGreaterThanOrEqual(3);
    expect(outside.length).toBeGreaterThanOrEqual(3);
    for (const [, { left }] of beside) expect(left).toBeGreaterThanOrEqual(MARGIN + 108 - 0.5);
    for (const [, { left }] of outside) expect(left).toBeCloseTo(MARGIN, 0);
  });
});
