import { describe, expect, test } from 'bun:test';
import { parseColor, toCmyk, toRgb } from './color';

describe('colours (adr/0130)', () => {
  test('hex and cmyk() text', () => {
    expect(parseColor('#ff8000')).toEqual([1, 128 / 255, 0]);
    expect(parseColor('cmyk(0 0.2 1 0.1)')).toEqual([0, 0.2, 1, 0.1]);
    for (const bad of ['red', '#fff', 'cmyk(0 0 0)', 'cmyk(0 0 0 2)', 'cmyk(a 0 0 0)']) {
      expect(parseColor(bad)).toBeUndefined();
    }
  });

  test('plain conversions: grey goes to black, and back', () => {
    expect(toCmyk([1, 1, 1])).toEqual([0, 0, 0, 0]);
    expect(toCmyk([0, 0, 0])).toEqual([0, 0, 0, 1]);
    expect(toCmyk([0.5, 0.5, 0.5])).toEqual([0, 0, 0, 0.5]);
    expect(toCmyk([1, 0, 0])).toEqual([0, 1, 1, 0]);
    const back = toRgb(toCmyk([0.2, 0.4, 0.6]));
    for (const [i, part] of [0.2, 0.4, 0.6].entries()) expect(back[i]).toBeCloseTo(part, 10);
    expect(toRgb([0, 0, 0, 1])).toEqual([0, 0, 0]);
  });
});
