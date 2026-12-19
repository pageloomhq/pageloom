import { describe, expect, test } from 'bun:test';
import { caretStops } from './caret';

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
});
