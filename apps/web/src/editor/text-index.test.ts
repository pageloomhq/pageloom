import { describe, expect, test } from 'bun:test';
import type { Layout } from '../engine/client';
import { buildIndex, caretBox, hitText, selectionRects, verticalMove } from './text-index';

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
