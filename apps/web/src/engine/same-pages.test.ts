import { describe, expect, test } from 'bun:test';
import type { PageInfo } from './protocol';
import { allPages, changedPages, sameValue } from './same-pages';

const page = (x: number): PageInfo => ({
  width: 600,
  height: 800,
  section: 0,
  boxes: [{ id: 'a', x, y: 0, width: 10, height: 10 }],
  texts: [],
});

describe('pages sent between layouts', () => {
  test('only changed pages are sent, and the layout comes out whole', () => {
    const before = [page(1), page(2), page(3)];
    const after = [page(1), page(9), page(3), page(4)];
    const sent = changedPages(after, before);
    expect(sent).toEqual([null, page(9), null, page(4)]);
    expect(allPages(sent, before)).toEqual(after);
  });

  test('a shorter layout has fewer pages', () => {
    const sent = changedPages([page(1)], [page(1), page(2)]);
    expect(allPages(sent, [page(1), page(2)])).toEqual([page(1)]);
  });

  test('a missing key and an undefined one differ, as do an array and an object', () => {
    expect(sameValue({ a: undefined }, { b: undefined })).toBe(false);
    expect(sameValue([], {})).toBe(false);
    expect(sameValue([1, 2], [1, 2, 3])).toBe(false);
  });
});
