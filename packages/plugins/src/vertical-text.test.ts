// Vertical text in canvas frames (adr/0227).
import { describe, expect, test } from 'bun:test';
import { type Block, build, setCanvasItem, type TemplateDocument } from '@pageloom/core';
import type { GlyphRun } from '@pageloom/display-list';
import {
  createMemoryResources,
  GROUP_BOX_TYPE,
  type LayoutBox,
  layoutDocument,
} from '@pageloom/engine';
import { isUpright, turned } from './canvas/vertical';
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

const template = (body: Block[]) =>
  build.template(
    [
      build.section(body, {
        page: {
          size: { width: 400, height: 400 },
          margins: { top: 0, right: 0, bottom: 0, left: 0 },
        },
      }),
    ],
    { fonts: [{ id: 'body', family: 'Noto Sans', source: 'builtin' }] },
  );
const para = (id: string, text: string) => build.paragraph([build.text(text)], { id }) as Block;
const canvas = (children: object[]) =>
  ({ id: 'cv', t: 'canvas', height: 400, children }) as never as Block;

/** A run as the text service makes it: x along the line, y at the baseline. */
const run = (text: string, size = 10): GlyphRun => {
  const chars = Array.from(text);
  let offset = 0;
  const clusters = chars.map((c) => {
    const at = offset;
    offset += c.length;
    return at;
  });
  return {
    fontId: 'f',
    size,
    color: { kind: 'solid', color: [0, 0, 0] },
    text,
    glyphs: new Uint16Array(chars.length).fill(1),
    x: new Float32Array(chars.map((_, i) => i * size)),
    y: new Float32Array(chars.length).fill(8),
    clusters: new Uint32Array(clusters),
    direction: 'ltr',
    script: 'Hani',
  };
};

const boxOf = (runs: GlyphRun[]): LayoutBox => ({
  id: 'v',
  type: 'paragraph',
  kind: 'block',
  x: 0,
  y: 0,
  width: 100,
  height: 12,
  lines: [{ y: 0, height: 12, baseline: 8, runs, start: 0, end: 10 }],
  children: [],
  breaks: [],
  keep: {},
  source: { blockId: 'v', path: 'v' },
});

describe('vertical text', () => {
  test('which characters stand upright', () => {
    for (const c of ['漢', 'か', 'カ', '한', '、', 'Ａ', '1']) {
      expect([c, isUpright(c.codePointAt(0) ?? 0)]).toEqual([c, c !== '1']);
    }
    for (const c of ['「', 'ー', '（', 'a'])
      expect([c, isUpright(c.codePointAt(0) ?? 0)]).toEqual([c, false]);
  });

  test('the box is turned a quarter into its frame; upright characters get boxes turned back', () => {
    const frame = { x: 10, y: 20, w: 40, h: 100 };
    const made = turned(boxOf([run('漢字ab「c」')]), frame);
    expect(made.type).toBe(GROUP_BOX_TYPE);
    expect([made.x, made.y, made.width, made.height]).toEqual([10, 20, 40, 100]);
    const inner = made.children[0] as LayoutBox;
    expect(inner.rotation?.degrees).toBe(90);
    // Centred in the frame: as wide as the frame is high, before turning.
    expect([inner.x, inner.y, inner.width, inner.height]).toEqual([-30, 30, 100, 40]);
    const sideways = inner.lines?.[0]?.runs ?? [];
    expect(sideways.map((r) => r.text)).toEqual(['ab「c」']);
    expect(Array.from(sideways[0]?.clusters ?? [])).toEqual([0, 1, 2, 3, 4]);
    const upright = inner.children.filter((child) => child.rotation?.degrees === -90);
    expect(upright.map((child) => child.lines?.[0]?.runs[0]?.text)).toEqual(['漢', '字']);
    // Each stands where it was along the line, its glyph at the box's left.
    expect(upright.map((child) => child.x)).toEqual([0, 10]);
    expect(upright[1]?.lines?.[0]?.runs[0]?.x[0]).toBe(0);
  });

  test('Latin text in a vertical frame is set at the frame height and turned', async () => {
    const doc = await layoutDocument(
      template([
        canvas([
          {
            frame: { x: 100, y: 50, w: 60, h: 200 },
            block: para('v', 'Sideways words in a column'),
            writingMode: 'vertical-rl',
          },
        ]),
      ]),
      {},
      { plugins: builtinPlugins, resources },
    );
    const commands = doc.displayLists[0]?.commands ?? [];
    const turns = commands.filter((c) => c.op === 'transform');
    expect(turns.length).toBe(1);
    const texts = commands.flatMap((c) => (c.op === 'text' ? [c.run.text] : []));
    expect(texts.join(' ')).toContain('Sideways');
  });

  test('vertical text that needs more columns than its frame is refused, as is linking it', async () => {
    const long = 'word '.repeat(200);
    const render = (children: object[]) =>
      layoutDocument(template([canvas(children)]), {}, { plugins: builtinPlugins, resources });
    await expect(
      render([
        { frame: { x: 0, y: 0, w: 20, h: 60 }, block: para('v', long), writingMode: 'vertical-rl' },
      ]),
    ).rejects.toThrow('more columns');
    await expect(
      render([
        {
          frame: { x: 0, y: 0, w: 50, h: 60 },
          block: para('v', 'a'),
          writingMode: 'vertical-rl',
          flowInto: 'w',
        },
        { frame: { x: 0, y: 100, w: 50, h: 60 }, block: build.paragraph([], { id: 'w' }) },
      ]),
    ).rejects.toThrow('does not continue');
  });

  test('the studio command sets and clears it on text only', () => {
    const doc = template([
      canvas([
        { frame: { x: 0, y: 0, w: 50, h: 60 }, block: para('v', 'a') },
        {
          frame: { x: 0, y: 100, w: 50, h: 60 },
          block: { id: 'q', t: 'qr', value: 'x' },
        },
      ]),
    ]) as TemplateDocument;
    const on = setCanvasItem(doc, { id: 'v', vertical: true });
    const items = (on.sections[0]!.body[0] as never as { children: { writingMode?: string }[] })
      .children;
    expect(items[0]?.writingMode).toBe('vertical-rl');
    const off = setCanvasItem(on, { id: 'v', vertical: false });
    expect(
      (off.sections[0]!.body[0] as never as { children: { writingMode?: string }[] }).children[0]
        ?.writingMode,
    ).toBeUndefined();
    expect(() => setCanvasItem(doc, { id: 'q', vertical: true })).toThrow();
  });
});
