import { describe, expect, test } from 'bun:test';
import { lineGeometry } from '../engine/caret';
import type { Layout } from '../engine/client';
import {
  buildIndex,
  caretBox,
  hitText,
  nearestText,
  readsRightToLeft,
  selectionRects,
  verticalMove,
  visualStep,
} from './text-index';

const line = (y: number, start: number, end: number) => ({
  y,
  height: 10,
  baseline: 8,
  start,
  end,
  xs: Array.from({ length: end - start + 1 }, (_, i) => 100 + i * 5),
});

const layout = {
  id: 1,
  ms: 0,
  pages: [
    {
      width: 600,
      height: 800,
      section: 0,
      boxes: [],
      texts: [
        {
          id: 'a',
          x: 100,
          y: 50,
          width: 400,
          height: 20,
          lines: [line(50, 0, 10), line(60, 10, 14)],
        },
        { id: 'b', x: 100, y: 80, width: 400, height: 10, lines: [line(80, 0, 3)] },
      ],
    },
  ],
} as Layout;

describe('text index', () => {
  const index = buildIndex(layout);

  test('orders blocks and lines, and places a caret', () => {
    expect(index.blocks).toEqual(['a', 'b']);
    expect(index.lines).toHaveLength(3);
    expect(caretBox(index, 'a', 10)).toEqual({ page: 0, x: 100, y: 60, height: 10 });
    expect(caretBox(index, 'a', 14)).toEqual({ page: 0, x: 120, y: 60, height: 10 });
  });

  test('a point on no text goes to the nearest', () => {
    // Below the last line, beside a line, and between the blocks.
    expect(nearestText(index, 0, 300, 700)).toEqual({ block: 'b', offset: 3 });
    expect(nearestText(index, 0, 20, 65)).toEqual({ block: 'a', offset: 10 });
    expect(nearestText(index, 0, 112, 78)).toEqual({ block: 'b', offset: 2 });
    expect(nearestText(index, 1, 100, 60)).toBeNull();
  });

  test('line spacing makes no taller caret', () => {
    const spaced = { ...line(50, 0, 3), height: 40, baseline: 24, size: 10 };
    const page = {
      ...layout.pages[0],
      texts: [{ id: 'a', x: 100, y: 50, width: 400, height: 40, lines: [spaced] }],
    };
    const box = caretBox(buildIndex({ ...layout, pages: [page] } as Layout), 'a', 1);
    expect(box?.y).toBeCloseTo(63.31);
    expect(box?.height).toBeCloseTo(13.62);
  });

  test('hits text by point and moves between lines keeping x', () => {
    expect(hitText(index, 0, 112, 55)).toEqual({ block: 'a', offset: 2 });
    expect(hitText(index, 0, 112, 85)).toEqual({ block: 'b', offset: 2 });
    expect(hitText(index, 0, 112, 300)).toBeNull();
    expect(verticalMove(index, 'a', 2, 1, 110)).toEqual({ block: 'a', offset: 12 });
    expect(verticalMove(index, 'a', 12, 1, 110)).toEqual({ block: 'b', offset: 2 });
    expect(verticalMove(index, 'a', 2, -1, 110)).toBeNull();
  });

  test('a selection across blocks covers every line between', () => {
    const rects = selectionRects(index, { block: 'a', offset: 5 }, { block: 'b', offset: 2 })
      .get(0)
      ?.map((r) => [r.x, r.y, r.width]);
    expect(rects).toEqual([
      [125, 50, 29],
      [100, 60, 24],
      [100, 80, 10],
    ]);
  });
});

// "ab سلام cd" as the engine lays it out (see engine/caret.test.ts).
const glyphs = (text: string, xs: number[], clusters: number[], direction: 'ltr' | 'rtl' = 'ltr') =>
  ({
    text,
    glyphs: new Uint16Array(xs.length),
    x: new Float32Array(xs),
    y: new Float32Array(xs.length),
    clusters: new Uint32Array(clusters),
    direction,
  }) as never;
const mixed = {
  y: 0,
  height: 10,
  baseline: 8,
  start: 0,
  end: 10,
  ...lineGeometry({
    start: 0,
    end: 10,
    runs: [
      glyphs('ab ', [0, 6, 13], [0, 1, 2]),
      glyphs('سلام', [16, 21, 25, 28], [3, 2, 1, 0], 'rtl'),
      glyphs(' ', [36], [0]),
      glyphs('cd', [39, 44], [0, 1]),
    ],
    map: {
      origin: new Uint32Array([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10]),
      runs: [0, 3, 7, 8],
      ends: [16, 36, 39, 51],
    },
  }),
};

describe('mixed directions', () => {
  const all = () => true;
  test('arrows move as drawn: right through the Arabic word goes back in the text', () => {
    const seen: number[] = [];
    let at: { offset: number; x: number } | null = { offset: 0, x: 0 };
    while (at) {
      seen.push(at.offset);
      at = visualStep(mixed, at.offset, 1, all, at.x);
    }
    expect(seen).toEqual([0, 1, 2, 3, 6, 5, 4, 3, 8, 9, 10]);
    // And back again, left.
    expect(visualStep(mixed, 8, -1, all)).toEqual({ offset: 7, x: 36 });
    expect(visualStep(mixed, 3, -1, all, 36)).toEqual({ offset: 4, x: 28 });
    expect(visualStep(mixed, 0, -1, all)).toBeNull();
    expect(readsRightToLeft(mixed)).toBe(false);
  });

  test('grapheme edges only', () => {
    expect(visualStep(mixed, 3, 1, (offset) => offset !== 6, 16)).toEqual({ offset: 5, x: 25 });
  });

  test('a selection across the change of direction is two rectangles', () => {
    const index = buildIndex({
      ...layout,
      pages: [
        {
          width: 600,
          height: 800,
          section: 0,
          boxes: [],
          texts: [{ id: 'm', x: 0, y: 0, width: 60, height: 10, lines: [mixed] }],
        },
      ],
    } as Layout);
    // "b سل": offsets 1 to 5.
    const rects = selectionRects(index, { block: 'm', offset: 1 }, { block: 'm', offset: 5 }).get(
      0,
    );
    expect(rects?.map((rect) => [rect.x, rect.x + rect.width])).toEqual([
      [6, 16],
      [25, 36],
    ]);
    expect(caretBox(index, 'm', 3)).toMatchObject({ x: 36, alt: 16 });
  });
});
