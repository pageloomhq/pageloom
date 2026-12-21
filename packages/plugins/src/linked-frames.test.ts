// Linked text frames (adr/0225): text a canvas frame cannot hold continues in the frame its item
// names, set again at that frame's width, and on through the chain; the last frame holds the rest.
import { describe, expect, test } from 'bun:test';
import { type Block, build, setCanvasItem, type TemplateDocument } from '@pageloom/core';
import type { GlyphRun } from '@pageloom/display-list';
import { createMemoryResources, type LaidOutDocument, layoutDocument } from '@pageloom/engine';
import { builtinPlugins } from './registry';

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
  [],
);

const MARGIN = 20;
const template = (body: Block[]) =>
  build.template(
    [
      build.section(body, {
        page: {
          size: { width: 600, height: 800 },
          margins: { top: MARGIN, right: MARGIN, bottom: MARGIN, left: MARGIN },
        },
      }),
    ],
    { fonts: [{ id: 'body', family: 'Noto Sans', source: 'builtin' }] },
  );
const render = (body: Block[]) =>
  layoutDocument(template(body), {}, { plugins: builtinPlugins, resources });

const runsOf = ({ displayLists }: LaidOutDocument): GlyphRun[] =>
  displayLists[0]?.commands.flatMap((c) => (c.op === 'text' ? [c.run] : [])) ?? [];

/** Lines by baseline: where they start and how far they reach. */
const lines = (doc: LaidOutDocument) => {
  const found = new Map<number, { left: number; right: number; text: string }>();
  for (const run of runsOf(doc)) {
    const y = Math.round(run.y[0] ?? 0);
    const left = run.x[0] ?? 0;
    const right = run.x.at(-1) ?? 0;
    const was = found.get(y);
    found.set(y, {
      left: Math.min(was?.left ?? left, left),
      right: Math.max(was?.right ?? right, right),
      text: (was?.text ?? '') + (run.text ?? ''),
    });
  }
  return [...found.entries()].sort((a, b) => a[0] - b[0]);
};

const numbered = Array.from({ length: 60 }, (_, i) => `word${i + 1}`).join(' ');
const para = (id: string, text: string, extra: object = {}) =>
  build.paragraph(text ? [build.text(text)] : [], { id, ...extra } as never) as Block;

type Item = {
  frame: { x: number; y: number; w: number; h: number };
  block: Block;
  flowInto?: string;
};
const canvas = (children: Item[]) =>
  ({ id: 'cv', t: 'canvas', height: 600, children }) as never as Block;

describe('linked text frames', () => {
  test('text runs from the first frame into the next, at its own width, in order', async () => {
    const doc = await render([
      canvas([
        { frame: { x: 0, y: 0, w: 200, h: 60 }, block: para('a', numbered), flowInto: 'b' },
        { frame: { x: 300, y: 100, w: 150, h: 400 }, block: para('b', '') },
      ]),
    ]);
    const found = lines(doc);
    const first = found.filter(([, l]) => l.left < MARGIN + 250);
    const second = found.filter(([, l]) => l.left >= MARGIN + 300 - 0.5);
    expect(first.length).toBeGreaterThanOrEqual(2);
    expect(second.length).toBeGreaterThanOrEqual(2);
    for (const [y] of first) expect(y).toBeLessThan(MARGIN + 60);
    for (const [y] of second) expect(y).toBeGreaterThan(MARGIN + 100);
    for (const [, l] of second) expect(l.right).toBeLessThanOrEqual(MARGIN + 450 + 0.5);
    // Every word is set once, in order, across the two frames.
    const text = [...first, ...second].map(([, l]) => l.text).join(' ');
    const words = text.split(/\s+/).filter(Boolean);
    expect(words).toEqual(numbered.split(' '));
  });

  test('a chain of three, the first line indent only in the first frame, and frames left empty', async () => {
    const short = Array.from({ length: 20 }, (_, i) => `w${i + 1}`).join(' ');
    const doc = await render([
      canvas([
        {
          frame: { x: 0, y: 0, w: 120, h: 40 },
          block: para('a', short, { paragraph: { indent: { firstLine: 30 } } }),
          flowInto: 'b',
        },
        { frame: { x: 200, y: 100, w: 120, h: 20 }, block: para('b', ''), flowInto: 'c' },
        { frame: { x: 400, y: 200, w: 120, h: 200 }, block: para('c', '') },
      ]),
    ]);
    const found = lines(doc);
    const starts = (from: number) =>
      found.filter(([, l]) => l.left >= MARGIN + from - 0.5 && l.left < MARGIN + from + 60);
    expect(starts(0)[0]?.[1].left).toBeCloseTo(MARGIN + 30, 0);
    expect(starts(200)[0]?.[1].left).toBeCloseTo(MARGIN + 200, 0);
    expect(starts(400).length).toBeGreaterThan(0);

    // With room for everything in the first frame, the others stay empty.
    const roomy = await render([
      canvas([
        { frame: { x: 0, y: 0, w: 500, h: 200 }, block: para('a', short), flowInto: 'b' },
        { frame: { x: 0, y: 300, w: 120, h: 40 }, block: para('b', '') },
      ]),
    ]);
    for (const [y] of lines(roomy)) expect(y).toBeLessThan(MARGIN + 200);
  });

  test('chains that cannot be set are refused', async () => {
    const into = (block: Block) => ({ frame: { x: 0, y: 100, w: 100, h: 50 }, block });
    const source = { frame: { x: 0, y: 0, w: 100, h: 50 }, block: para('a', numbered) };
    await expect(render([canvas([{ ...source, flowInto: 'nowhere' }])])).rejects.toThrow(
      'no other item',
    );
    await expect(
      render([canvas([{ ...source, flowInto: 'b' }, into(para('b', 'Own text'))])]),
    ).rejects.toThrow('empty paragraph');
    await expect(
      render([
        canvas([
          { ...source, flowInto: 'b' },
          { ...into(para('b', '')), flowInto: 'a' },
        ]),
      ]),
    ).rejects.toThrow();
  });

  test('the studio command links frames and refuses a loop', () => {
    const doc = template([
      canvas([
        { frame: { x: 0, y: 0, w: 100, h: 50 }, block: para('a', numbered) },
        { frame: { x: 0, y: 100, w: 100, h: 50 }, block: para('b', '') },
        { frame: { x: 0, y: 200, w: 100, h: 50 }, block: para('c', 'Has text') },
      ]),
    ]) as TemplateDocument;
    const linked = setCanvasItem(doc, { id: 'a', flowInto: 'b' });
    const items = (linked.sections[0]!.body[0] as never as { children: Item[] }).children;
    expect(items[0]?.flowInto).toBe('b');
    expect(() => setCanvasItem(linked, { id: 'b', flowInto: 'a' })).toThrow();
    expect(() => setCanvasItem(doc, { id: 'a', flowInto: 'c' })).toThrow();
    const unlinked = setCanvasItem(linked, { id: 'a', flowInto: null });
    expect(
      (unlinked.sections[0]!.body[0] as never as { children: Item[] }).children[0]?.flowInto,
    ).toBeUndefined();
  });
});
