import { describe, expect, test } from 'bun:test';
import { afterSpaces, caretStops, lineGeometry } from './caret';

const run = (text: string, xs: number[], clusters: number[], direction: 'ltr' | 'rtl' = 'ltr') =>
  ({
    text,
    glyphs: new Uint16Array(xs.length),
    x: new Float32Array(xs),
    y: new Float32Array(xs.length),
    clusters: new Uint32Array(clusters),
    direction,
  }) as never;

describe('caret stops', () => {
  test('one stop per offset, the end of the run last', () => {
    const line = {
      start: 0,
      end: 3,
      runs: [run('abc', [0, 10, 20], [0, 1, 2])],
      map: { origin: new Uint32Array([0, 1, 2, 3]), runs: [0], ends: [30] },
    };
    expect(caretStops(line)).toEqual([0, 10, 20, 30]);
  });

  test('offsets inside a ligature share its width', () => {
    const line = {
      start: 5,
      end: 8,
      runs: [run('ffi', [100], [0])],
      map: { origin: new Uint32Array([5, 6, 7, 8]), runs: [0], ends: [130] },
    };
    expect(caretStops(line)).toEqual([100, 110, 120, 130]);
  });

  test('an empty line has one stop', () => {
    expect(caretStops({ start: 0, end: 0, runs: [] })).toEqual([0]);
  });

  // "ab سلام cd" as the engine lays it out: the Arabic glyphs are drawn left to right, last letter first.
  const mixed = {
    start: 0,
    end: 10,
    runs: [
      run('ab ', [0, 6, 13], [0, 1, 2]),
      run('سلام', [16, 21, 25, 28], [3, 2, 1, 0], 'rtl'),
      run(' ', [36], [0]),
      run('cd', [39, 44], [0, 1]),
    ],
    map: {
      origin: new Uint32Array([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10]),
      runs: [0, 3, 7, 8],
      ends: [16, 36, 39, 51],
    },
  };

  test('right-to-left letters begin at their right edge', () => {
    expect(caretStops(mixed)).toEqual([0, 6, 13, 36, 28, 25, 21, 36, 39, 44, 51]);
  });

  test('a mixed line has spans per character and a second caret where the direction changes', () => {
    const geometry = lineGeometry(mixed);
    expect(geometry.spans?.slice(6, 8)).toEqual([28, 36]);
    expect(geometry.spans?.slice(12, 14)).toEqual([16, 21]);
    expect(geometry.alt).toEqual([3, 16, 7, 16]);
    expect(lineGeometry({ ...mixed, end: 3, runs: mixed.runs.slice(0, 1) }).spans).toBeUndefined();
  });

  test('a line given again keeps its geometry, unless its runs moved', () => {
    const line = {
      start: 0,
      end: 3,
      runs: [run('abc', [0, 10, 20], [0, 1, 2])],
      map: { origin: new Uint32Array([0, 1, 2, 3]), runs: [0], ends: [30] },
    };
    const first = lineGeometry(line);
    expect(lineGeometry({ ...line, runs: [...line.runs] })).toBe(first);
    const moved = { ...line, runs: [run('abc', [5, 15, 25], [0, 1, 2])] };
    expect(lineGeometry(moved).xs.slice(0, 3)).toEqual([5, 15, 25]);
  });
});

describe('after the spaces a text ends with', () => {
  test('the caret stands one space on, however many there are', () => {
    expect(afterSpaces([0, 5, 9], 1, 3, [0, 100])).toEqual([0, 5, 9, 12]);
    expect(afterSpaces([0, 5, 9], 2, 3, [0, 100])).toEqual([0, 5, 9, 12, 12]);
  });

  test('it stays inside the box, and goes left in right-to-left text', () => {
    expect(afterSpaces([0, 5, 99], 1, 3, [0, 100])).toEqual([0, 5, 99, 100]);
    expect(afterSpaces([100, 95, 91], 1, 3, [0, 100])).toEqual([100, 95, 91, 88]);
  });

  test('a text of spaces only', () => {
    expect(afterSpaces([20], 1, 3, [20, 100])).toEqual([20, 23]);
  });
});
