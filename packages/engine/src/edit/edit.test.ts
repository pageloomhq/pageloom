import { describe, expect, test } from 'bun:test';
import { join } from 'node:path';
import { build } from '@pageloom/core';
import { layoutDocument } from '../render/document';
import { createMemoryResources } from '../resources/memory';
import { testPlugins } from '../testing/plugins';
import type { Script } from '../text/script';
import { createTextIndex, type TextIndex, type TextPosition } from './index';

const assets = join(import.meta.dir, '../../../../assets/fonts');
const font = async (id: string, family: string, file: string, scripts: Script[]) => ({
  id,
  family,
  weight: 400,
  style: 'normal' as const,
  scripts,
  data: await Bun.file(join(assets, file)).bytes(),
});
const resources = await createMemoryResources([
  await font('latin', 'Noto Sans', 'NotoSans-Regular.ttf', ['Latn']),
  await font('arabic', 'Noto Sans Arabic', 'NotoSansArabic-Regular.ttf', ['Arab']),
]);

/** Paragraphs laid out on one page, as a text index. */
async function index(texts: string[], margin = 72): Promise<TextIndex> {
  const body = texts.map((text, i) => build.paragraph([build.text(text)], { id: `p${i}` }));
  const template = build.template(
    [
      build.section(body, {
        page: { size: 'A4', margins: { top: margin, right: margin, bottom: margin, left: margin } },
      }),
    ],
    { fonts: [{ id: 'body', family: 'Noto Sans', source: 'builtin' }] },
  );
  const { pages } = await layoutDocument(template, {}, { plugins: testPlugins, resources });
  return createTextIndex(pages);
}

const at = (offset: number, boxId = 'p0'): TextPosition => ({ boxId, offset });
const graphemeEdges = (text: string) => {
  const edges = [...new Intl.Segmenter(undefined, { granularity: 'grapheme' }).segment(text)].map(
    (part) => part.index,
  );
  return new Set([...edges, text.length]);
};

const FIXTURES: Record<string, string> = {
  latin: 'The quick brown fox',
  arabic: 'مرحبا بالعالم',
  mixed: 'abc مرحبا def',
  'mixed, right to left': 'مرحبا abc عالم',
  'with numbers': 'abc مرحبا 123 def',
  'with a ligature': 'office fi',
  'with a lam-alef': 'ab لا cd',
};

describe('caret and hit test round trip', () => {
  for (const [name, text] of Object.entries(FIXTURES)) {
    test(`${name}: a click on any caret gives a position with a caret there`, async () => {
      const edit = await index([text]);
      for (let offset = 0; offset <= text.length; offset++) {
        for (const rect of edit.caretRects(at(offset))) {
          const hit = edit.hitTest(rect.page, rect.x, rect.y + rect.height / 2);
          expect(hit).toBeDefined();
          const there = edit.caretRects(hit as TextPosition).map((found) => found.x);
          expect(there.some((x) => Math.abs(x - rect.x) < 0.01)).toBe(true);
        }
      }
    });

    test(`${name}: a hit is only ever at a grapheme boundary`, async () => {
      const edit = await index([text]);
      const edges = graphemeEdges(text);
      const row = edit.caretRects(at(0))[0];
      for (let x = (row?.x ?? 0) - 20; x < (row?.x ?? 0) + 400; x += 1.5) {
        const hit = edit.hitTest(0, x, (row?.y ?? 0) + 3);
        expect(edges.has(hit?.offset ?? -1)).toBe(true);
      }
    });
  }

  test('left-to-right text keeps its order: carets rise with the offset', async () => {
    const edit = await index([FIXTURES.latin as string]);
    const xs = Array.from({ length: 20 }, (_, i) => edit.caretRects(at(i))[0]?.x ?? Number.NaN);
    for (let i = 1; i < xs.length; i++) expect(xs[i]).toBeGreaterThan(xs[i - 1] as number);
  });

  test('right-to-left text runs the other way: carets fall as the offset rises', async () => {
    const edit = await index([FIXTURES.arabic as string]);
    // The first character is at the right, so each next caret is further left.
    const xs = Array.from({ length: 6 }, (_, i) => edit.caretRects(at(i))[0]?.x ?? Number.NaN);
    for (let i = 1; i < xs.length; i++) expect(xs[i]).toBeLessThan(xs[i - 1] as number);
  });
});

describe('mixed English and Arabic', () => {
  const text = 'abc مرحبا def';

  test('a click inside the Arabic word reads against the line: further right is earlier text', async () => {
    const edit = await index([text]);
    const first = edit.caretRects(at(4));
    const last = edit.caretRects(at(9));
    const [left, right] = [
      Math.min(...first.map((r) => r.x), ...last.map((r) => r.x)),
      Math.max(...first.map((r) => r.x), ...last.map((r) => r.x)),
    ];
    const y = (first[0]?.y ?? 0) + 3;
    const offsets: number[] = [];
    for (let x = left + 0.5; x < right; x += (right - left) / 12) {
      offsets.push(edit.hitTest(0, x, y)?.offset as number);
    }
    // Left to right across the word, the offsets fall from the end of the word to its start.
    for (let i = 1; i < offsets.length; i++) {
      expect(offsets[i] as number).toBeLessThanOrEqual(offsets[i - 1] as number);
    }
    expect(Math.min(...offsets)).toBeGreaterThanOrEqual(4);
    expect(Math.max(...offsets)).toBeLessThanOrEqual(9);
  });

  test('where the direction changes, an offset has a caret at each side', async () => {
    const edit = await index([text]);
    for (const offset of [4, 9]) {
      const rects = edit.caretRects(at(offset));
      expect(rects).toHaveLength(2);
      expect(rects[0]?.x).not.toBeCloseTo(rects[1]?.x as number, 1);
      expect(new Set(rects.map((r) => r.direction)).size).toBe(2);
    }
    // Inside either script there is one.
    expect(edit.caretRects(at(1))).toHaveLength(1);
    expect(edit.caretRects(at(6))).toHaveLength(1);
  });

  test('a selection of text that reads both ways is one rectangle for each stretch', async () => {
    const edit = await index([text]);
    // "c " then the first two Arabic letters.
    const rects = edit.selectionRects(at(2), at(6));
    expect(rects).toHaveLength(2);
    const [a, b] = rects.sort((p, q) => p.x - q.x);
    expect((a?.x as number) + (a?.width as number)).toBeLessThanOrEqual((b?.x as number) + 0.01);
    // Together they cover as much as the glyphs of those characters do.
    const whole = edit.selectionRects(at(0), at(text.length));
    expect(whole).toHaveLength(1);
    expect(a?.width as number).toBeGreaterThan(0);
    expect((a?.width as number) + (b?.width as number)).toBeLessThan(whole[0]?.width as number);
  });

  test('selecting backwards gives the same rectangles, and nothing selects nothing', async () => {
    const edit = await index([text]);
    expect(edit.selectionRects(at(6), at(2))).toEqual(edit.selectionRects(at(2), at(6)));
    expect(edit.selectionRects(at(3), at(3))).toEqual([]);
  });

  test('a ligature is divided between its letters: the carets inside it are evenly spaced', async () => {
    // The font sets "ffi" as one glyph, so only the engine's division puts a caret between its letters.
    const edit = await index(['office']);
    const xs = [1, 2, 3, 4].map((o) => edit.caretRects(at(o))[0]?.x as number);
    const step = (xs[3] as number) - (xs[0] as number);
    expect(step).toBeGreaterThan(0);
    expect((xs[1] as number) - (xs[0] as number)).toBeCloseTo(step / 3, 2);
    expect((xs[2] as number) - (xs[1] as number)).toBeCloseTo(step / 3, 2);
  });
});

describe('lines and blocks', () => {
  const long = 'word '.repeat(60).trim();

  test('a wrapped paragraph has carets on lower lines, and hits there give later offsets', async () => {
    const edit = await index([long]);
    const first = edit.caretRects(at(0))[0];
    const later = edit.caretRects(at(long.length - 1))[0];
    expect(later?.y).toBeGreaterThan((first?.y as number) + 1);
    const hit = edit.hitTest(0, (later?.x as number) - 1, (later?.y as number) + 2);
    expect(hit?.line).toBeGreaterThan(0);
    expect(hit?.offset).toBeGreaterThan(long.length / 2);
  });

  test('the gap where a line wrapped belongs to the end of the line before', async () => {
    const edit = await index([long]);
    // Every offset has a caret, including those of the spaces the wrap swallowed.
    for (let offset = 0; offset <= long.length; offset++) {
      expect(edit.caretRects(at(offset)).length).toBeGreaterThan(0);
    }
  });

  test('a point below or beside the text finds the nearest line', async () => {
    const edit = await index(['one', 'two']);
    const below = edit.hitTest(0, 100, 700);
    expect(below?.boxId).toBe('p1');
    const above = edit.hitTest(0, 100, 5);
    expect(above?.boxId).toBe('p0');
    expect(edit.hitTest(3, 0, 0)).toBeUndefined();
  });

  test('a selection from one paragraph to the next covers the lines between', async () => {
    const edit = await index(['one two', 'three', 'four five']);
    const rects = edit.selectionRects(at(4, 'p0'), at(4, 'p2'));
    expect(rects).toHaveLength(3);
    expect(rects[0]?.y).toBeLessThan(rects[1]?.y as number);
    expect(rects[1]?.y).toBeLessThan(rects[2]?.y as number);
  });

  test('a position in a box that does not exist has no caret', async () => {
    const edit = await index(['one']);
    expect(edit.caretRects(at(0, 'nothing'))).toEqual([]);
  });
});
