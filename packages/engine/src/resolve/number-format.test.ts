import { describe, expect, test } from 'bun:test';
import fc from 'fast-check';
import { formatNumber } from './number-format';

describe('formatNumber', () => {
  test('writes digits by default', () => {
    expect(formatNumber(0)).toBe('0');
    expect(formatNumber(1234, '1')).toBe('1234');
  });

  test('writes Roman numerals from 1 to 3999, and digits outside them', () => {
    const cases: [number, string][] = [
      [1, 'i'],
      [4, 'iv'],
      [9, 'ix'],
      [14, 'xiv'],
      [40, 'xl'],
      [90, 'xc'],
      [400, 'cd'],
      [1994, 'mcmxciv'],
      [3888, 'mmmdccclxxxviii'],
      [3999, 'mmmcmxcix'],
    ];
    for (const [value, written] of cases) {
      expect(formatNumber(value, 'i')).toBe(written);
      expect(formatNumber(value, 'I')).toBe(written.toUpperCase());
    }
    expect(formatNumber(0, 'i')).toBe('0');
    expect(formatNumber(4000, 'I')).toBe('4000');
  });

  test('writes letters as a base 26 count with no zero', () => {
    const cases: [number, string][] = [
      [1, 'a'],
      [26, 'z'],
      [27, 'aa'],
      [28, 'ab'],
      [52, 'az'],
      [53, 'ba'],
      [702, 'zz'],
      [703, 'aaa'],
    ];
    for (const [value, written] of cases) {
      expect(formatNumber(value, 'a')).toBe(written);
      expect(formatNumber(value, 'A')).toBe(written.toUpperCase());
    }
    expect(formatNumber(0, 'a')).toBe('0');
  });

  test('gives each number its own letters', () => {
    // Reading the letters back as a count gives the number.
    const read = (letters: string) =>
      [...letters].reduce((total, letter) => total * 26 + letter.charCodeAt(0) - 96, 0);
    fc.assert(
      fc.property(fc.integer({ min: 1, max: 2_000_000 }), (value) => {
        expect(read(formatNumber(value, 'a'))).toBe(value);
      }),
    );
  });
});
