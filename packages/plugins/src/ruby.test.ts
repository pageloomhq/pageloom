// Ruby (adr/0226): small text centred above its base, never broken inside, the line made taller.
import { describe, expect, test } from 'bun:test';
import { type Block, build, type Run } from '@pageloom/core';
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

const render = (runs: Run[], width = 400) =>
  layoutDocument(
    build.template(
      [
        build.section([build.paragraph(runs, { id: 'p' }) as Block], {
          page: {
            size: { width: width + 40, height: 400 },
            margins: { top: 20, right: 20, bottom: 20, left: 20 },
          },
        }),
      ],
      { fonts: [{ id: 'body', family: 'Noto Sans', source: 'builtin' }] },
    ),
    {},
    { plugins: builtinPlugins, resources },
  );

const runsOf = ({ displayLists }: LaidOutDocument): GlyphRun[] =>
  displayLists[0]?.commands.flatMap((c) => (c.op === 'text' ? [c.run] : [])) ?? [];
const ruby = (base: string, text: string): Run => ({ r: 'ruby', base, text });
const span = (run: GlyphRun) => [run.x[0] ?? 0, run.x.at(-1) ?? 0] as const;

describe('ruby', () => {
  test('the annotation stands centred above its base, at half the size', async () => {
    const doc = await render([build.text('Say '), ruby('Tokyo', 'to-kyo'), build.text(' now.')]);
    const runs = runsOf(doc);
    const base = runs.find((run) => run.text === 'Tokyo') as GlyphRun;
    const over = runs.find((run) => run.text === 'to-kyo') as GlyphRun;
    expect(base).toBeDefined();
    expect(over).toBeDefined();
    expect(over.size).toBeCloseTo(base.size / 2, 5);
    expect(over.y[0] as number).toBeLessThan((base.y[0] as number) - base.size * 0.6);
    // Their middles line up (the first glyph's left to the last glyph's left, roughly).
    const [b0, b1] = span(base);
    const [o0, o1] = span(over);
    expect(Math.abs((b0 + b1) / 2 - (o0 + o1) / 2)).toBeLessThan(base.size / 2);
    // The text after it starts after the base.
    const after = runs.find((run) => run.text.includes('now')) as GlyphRun;
    expect(after.x[0] as number).toBeGreaterThan(b1);
    // The base's text is there once, for search and copy.
    expect(runs.filter((run) => run.text.includes('Tokyo')).length).toBe(1);
  });

  test('a wide annotation widens its base, which is never broken, and the line is taller', async () => {
    const plain = await render([build.text('aa bb cc')]);
    const doc = await render([
      build.text('aa '),
      ruby('b b', 'a long annotation here'),
      build.text(' cc'),
    ]);
    const runs = runsOf(doc);
    const base = runs.find((run) => run.text === 'b b') as GlyphRun;
    const over = runs.find((run) => run.text === 'a long annotation here') as GlyphRun;
    const cc = runs.find((run) => run.text.includes('cc')) as GlyphRun;
    expect(cc.x[0] as number).toBeGreaterThan(over.x.at(-1) as number);
    // The base is centred: its first glyph stands well right of the annotation's.
    expect(base.x[0] as number).toBeGreaterThan((over.x[0] as number) + 5);
    const baseline = (d: LaidOutDocument) => runsOf(d)[0]?.y[0] as number;
    expect(baseline(doc)).toBeGreaterThan(baseline(plain));

    // In a narrow column the base keeps its space: "b b" stays on one line.
    const narrow = await render([build.text('aa '), ruby('b b', 'x'), build.text(' cc')], 30);
    const kept = runsOf(narrow).find((run) => run.text === 'b b');
    expect(kept).toBeDefined();
  });

  test('an empty base or annotation is refused by the schema', () => {
    expect(() => render([ruby('', 'x')])).toThrow('Must not be empty');
    expect(() => render([ruby('x', '')])).toThrow('Must not be empty');
  });
});
