import { describe, expect, test } from 'bun:test';
import { dirname, join } from 'node:path';
import fc from 'fast-check';
import { createParagraph } from '../text/paragraph';
import { loadFont } from '../text/shape';
import { type Box, type LayoutNode, layoutTree } from './layout';
import { computeFlex, type FlexNode, initLayout } from './taffy';

const assets = join(import.meta.dir, '../../../../assets/fonts');
const load = async (id: string, file: string) =>
  loadFont({ id, data: await Bun.file(join(assets, file)).bytes() });
const fonts = [
  await load('latin', 'NotoSans-Regular.ttf'),
  await load('devanagari', 'NotoSansDevanagari-Regular.ttf'),
  await load('arabic', 'NotoSansArabic-Regular.ttf'),
];
const taffy = dirname(Bun.resolveSync('taffy-layout/wasm', import.meta.dir));
initLayout(await Bun.file(join(taffy, 'taffy_wasm_bg.wasm')).bytes());

const paragraph = (text: string) => createParagraph(text, { fonts, size: 10 });
const LINE = paragraph('a').lineHeight;
const LONG = 'The quick brown fox jumps over the lazy dog and keeps on running';

const text = (id: string, value: string, rest: object = {}): LayoutNode => ({
  id,
  type: 'text',
  text: value,
  size: 10,
  ...rest,
});
const run = (tree: LayoutNode, width = 300) => layoutTree(tree, { fonts, x: 20, y: 30, width });
const find = (box: Box, id: string): Box => {
  const all = (b: Box): Box[] => [b, ...b.children.flatMap(all)];
  const found = all(box).find((b) => b.id === id);
  if (!found) throw new Error(`no box ${id}`);
  return found;
};
// Taffy works in 32-bit floats.
const near = (actual: number, expected: number) => expect(actual).toBeCloseTo(expected, 3);

describe('paragraph', () => {
  test('measures the longest word and the whole line', () => {
    const p = paragraph('a  wonderful day ');
    near(p.minWidth, paragraph('wonderful').maxWidth);
    near(p.maxWidth, paragraph('a wonderful day').maxWidth);
    expect(p.lines(p.maxWidth)).toEqual(['a wonderful day']);
    expect(p.lines(p.minWidth).length).toBeGreaterThan(1);
  });

  test('gives a word wider than the line a line of its own', () => {
    expect(paragraph('a incomprehensibilities b').lines(20)).toEqual([
      'a',
      'incomprehensibilities',
      'b',
    ]);
  });

  test('has no lines when empty', () => {
    expect(paragraph('   ').lines(100)).toEqual([]);
    expect(paragraph('').maxWidth).toBe(0);
  });

  test('never loses words, and only single words overflow', () => {
    const word = fc.constantFrom('a', 'WAVE', 'office,', 'किताब', 'क्षत्रिय', 'مرحبا', '(12)');
    fc.assert(
      fc.property(
        fc.array(word, { maxLength: 15 }),
        fc.integer({ min: 5, max: 200 }),
        (words, width) => {
          const lines = paragraph(words.join(' ')).lines(width);
          expect(lines.join(' ')).toBe(words.join(' '));
          for (const line of lines) {
            if (line.includes(' ')) {
              expect(paragraph(line).maxWidth).toBeLessThanOrEqual(width + 0.03);
            }
          }
        },
      ),
      { numRuns: 50 },
    );
  });
});

describe('layoutTree', () => {
  test('stacks children with padding and gaps', () => {
    const { root } = run({
      id: 'root',
      type: 'stack',
      gap: 4,
      padding: 6,
      children: [text('a', 'One'), text('b', LONG)],
    });
    const [a, b] = [find(root, 'a'), find(root, 'b')];
    expect([root.x, root.y, root.width]).toEqual([20, 30, 300]);
    expect([a.x, a.y, a.width]).toEqual([26, 36, 288]);
    near(a.height, LINE);
    near(b.y, a.y + a.height + 4);
    near(b.height, paragraph(LONG).lines(288).length * LINE);
    near(root.height, 6 + a.height + 4 + b.height + 6);
  });

  test('wraps text in the narrow column of a row and pushes the next block down', () => {
    const { root } = run({
      id: 'root',
      type: 'stack',
      children: [
        {
          id: 'row',
          type: 'row',
          gap: 10,
          children: [text('fixed', LONG, { width: 80 }), text('rest', 'Short', { grow: 1 })],
        },
        text('after', 'After'),
      ],
    });
    const [row, fixed, rest] = [find(root, 'row'), find(root, 'fixed'), find(root, 'rest')];
    expect([fixed.width, rest.x, rest.width]).toEqual([80, 110, 210]);
    near(row.height, paragraph(LONG).lines(80).length * LINE);
    // Columns of a row stretch to its height.
    near(rest.height, row.height);
    near(find(root, 'after').y, row.y + row.height);
  });

  test('shares the free width of a row without rounding it', () => {
    const { root } = run(
      {
        id: 'root',
        type: 'row',
        children: ['a', 'b', 'c'].map((id) => text(id, 'x', { grow: 1 })),
      },
      100,
    );
    near(find(root, 'a').width, 100 / 3);
    near(find(root, 'c').x, 20 + 200 / 3);
  });

  test('sizes columns of a row by their text and keeps a short one on one line', () => {
    const { root } = run({
      id: 'root',
      type: 'row',
      children: [text('short', 'Total amount'), text('long', `${LONG} ${LONG}`)],
    });
    const short = find(root, 'short');
    expect(short.width).toBeGreaterThanOrEqual(paragraph('amount').minWidth);
    expect(short.width + find(root, 'long').width).toBeCloseTo(300, 3);
  });

  test('does not wrap text that has exactly its own width', () => {
    for (const value of [LONG, 'कुल राशि', 'مرحبا بالعالم', 'AVATAR To Wa']) {
      const width = paragraph(value).maxWidth;
      const { root } = run(
        { id: 'root', type: 'row', children: [text('a', value), text('b', 'x')] },
        width + paragraph('x').maxWidth,
      );
      near(find(root, 'a').height, LINE);
    }
  });

  test('draws left-to-right text from the left and right-to-left text to the right', () => {
    const result = run({
      id: 'root',
      type: 'stack',
      children: [text('a', 'Left'), text('b', 'مرحبا', { direction: 'rtl' })],
    });
    const [left, right] = result.text;
    expect(left?.glyphs[0]?.x).toBe(20);
    near(left?.glyphs[0]?.y ?? 0, 30 + paragraph('a').baseline);
    expect(right?.glyphs[0]?.x).toBeCloseTo(320 - paragraph('مرحبا').maxWidth, 1);
  });

  test('rejects text that no font covers', () => {
    expect(() => run(text('a', '漢字'))).toThrow('no font covers');
  });

  test('reports an error thrown while Taffy is measuring', () => {
    const broken = {
      ...paragraph('x'),
      lines: () => {
        throw new Error('cannot wrap');
      },
    };
    const leaf: FlexNode = {
      direction: 'column',
      gap: 0,
      padding: 0,
      width: undefined,
      grow: undefined,
      children: [],
      paragraph: broken,
    };
    expect(() => computeFlex(leaf, 100)).toThrow('cannot wrap');
  });

  test('rejects impossible sizes', () => {
    expect(() => run({ id: 'root', type: 'stack', gap: -1, children: [] })).toThrow('root: gap');
    expect(() => run(text('a', 'x', { size: 0 }))).toThrow('size');
    expect(() => run(text('a', 'x'), Number.NaN)).toThrow('width');
  });

  test('gives the same result every time', () => {
    const tree = text('a', `${LONG} नमस्ते दुनिया`);
    expect(run(tree, 97)).toEqual(run(tree, 97));
  });
});
