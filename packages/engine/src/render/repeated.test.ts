import { describe, expect, test } from 'bun:test';
import type { LayoutBox } from '../contracts/layout';
import { createRepeatBudget } from './repeated';

const box = (glyphs: number, children: LayoutBox[] = []) =>
  ({
    children,
    lines: glyphs ? [{ runs: [{ glyphs: Array(glyphs).fill(1) }] }] : [],
    source: { blockId: 'u' },
  }) as never as LayoutBox;

describe('what repeats on every page', () => {
  test('is counted over all pages, with what each box holds', () => {
    const count = createRepeatBudget({ glyphs: 10, boxes: 100 });
    count(box(0, [box(4)]));
    count(box(6));
    expect(() => count(box(1))).toThrow('repeat too much');
  });

  test('counts boxes and lines also where there is no text', () => {
    const count = createRepeatBudget({ glyphs: 100, boxes: 4 });
    count(box(1, [box(0)]));
    count(box(0));
    expect(() => count(box(0))).toThrow('more blocks');
  });
});

test('counts the pictures of a line as it counts glyphs', () => {
  const count = createRepeatBudget({ glyphs: 10, boxes: 100 });
  const picture = { assetId: 'a', x: 0, y: 0, width: 1, height: 1 };
  const line = { runs: [], images: Array.from({ length: 6 }, () => picture) };
  count({ children: [], lines: [line], source: { blockId: 'u' } } as never);
  expect(() => count({ children: [], lines: [line], source: { blockId: 'u' } } as never)).toThrow(
    'repeat too much',
  );
});
