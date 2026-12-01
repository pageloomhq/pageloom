import { expect, test } from 'bun:test';
import type { PdfPage } from '../packages/pdf/src/index';
import {
  COLOUR_LIMIT,
  changeGlyph,
  matches,
  moveGlyph,
  smallestGlyphs,
  TILE_LIMIT,
  tint,
} from './canvas-check';
import { readResources } from './spike-scripts';
import { loadFonts } from './spike-scripts-doc';

const page: PdfPage = {
  width: 10,
  height: 10,
  items: [
    { type: 'rect', x: 0, y: 0, width: 1, height: 1, fill: [1, 1, 0] },
    {
      type: 'text',
      fontId: 'a',
      size: 1,
      fill: [0, 0, 0],
      glyphs: [
        { id: 3, x: 1, y: 1, text: ' ' },
        { id: 4, x: 2, y: 1, text: 'a' },
      ],
    },
  ],
};

test('moves one visible glyph and leaves the original alone', () => {
  const moved = moveGlyph(page, 1, 0);
  const xs = (p: PdfPage) =>
    p.items.flatMap((item) => (item.type === 'text' ? item.glyphs.map((glyph) => glyph.x) : []));
  expect(xs(moved)).toEqual([1, 3]);
  expect(xs(page)).toEqual([1, 2]);
  expect(() => moveGlyph({ ...page, items: [] }, 1, 0)).toThrow('no text');
});

test('tints rectangles, or text if there are none', () => {
  const [rect, text] = tint(page).items;
  expect(rect?.fill[0]).toBeLessThan(1);
  expect(rect?.fill[2]).toBeGreaterThan(0);
  expect(text?.fill).toEqual([0, 0, 0]);
  const plain = tint({ ...page, items: page.items.slice(1) });
  expect(plain.items[0]?.fill[0]).toBeGreaterThan(0);
});

test('removes or moves one chosen glyph', () => {
  const at = { item: 1, glyph: 1 };
  const glyphs = (p: PdfPage) => (p.items[1]?.type === 'text' ? p.items[1].glyphs : []);
  expect(glyphs(changeGlyph(page, at))).toHaveLength(1);
  expect(glyphs(changeGlyph(page, at, 1))[1]?.x).toBe(3);
  expect(glyphs(page)).toHaveLength(2);
  expect(() => changeGlyph(page, { item: 0, glyph: 0 })).toThrow('no such glyph');
});

test('picks the smallest visible glyphs first', async () => {
  const fonts = loadFonts((await readResources()).fonts);
  const [latin] = fonts;
  const glyphs = [...' W.'].map((char, i) => ({
    id: latin?.font.nominalGlyph(char.codePointAt(0) as number) as number,
    x: i,
    y: 0,
  }));
  const items = [
    {
      type: 'text' as const,
      fontId: latin?.id ?? '',
      size: 10,
      fill: [0, 0, 0] as [0, 0, 0],
      glyphs,
    },
  ];
  const found = smallestGlyphs({ width: 10, height: 10, items }, fonts, 5);
  // The space has no outline.
  expect(found.map((glyph) => glyph.glyph)).toEqual([2, 1]);
});

test('fails on either limit', () => {
  const clean = { differing: 0, worstTile: 0, worstColour: 0 };
  expect(matches(clean)).toBe(true);
  const limits = { ...clean, worstTile: TILE_LIMIT, worstColour: COLOUR_LIMIT };
  expect(matches(limits)).toBe(true);
  expect(matches({ ...limits, worstTile: TILE_LIMIT + 1 })).toBe(false);
  expect(matches({ ...limits, worstColour: COLOUR_LIMIT + 0.1 })).toBe(false);
});
