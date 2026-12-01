import { describe, expect, test } from 'bun:test';
import { formatName, formatNumber, utf16Hex } from './syntax';

describe('formatNumber', () => {
  test('writes at most four decimals without exponents', () => {
    expect(formatNumber(12)).toBe('12');
    expect(formatNumber(0.1 + 0.2)).toBe('0.3');
    expect(formatNumber(-3.5)).toBe('-3.5');
    expect(formatNumber(1.23456)).toBe('1.2346');
    expect(formatNumber(1e-9)).toBe('0');
    expect(formatNumber(-1e-9)).toBe('0');
    expect(formatNumber(-0)).toBe('0');
    expect(formatNumber(100)).toBe('100');
    expect(formatNumber(1e9)).toBe('1000000000');
  });

  test('rejects values a PDF cannot hold', () => {
    for (const bad of [Number.NaN, Number.POSITIVE_INFINITY, -Number.POSITIVE_INFINITY, 1e10]) {
      expect(() => formatNumber(bad)).toThrow();
    }
  });
});

describe('formatName', () => {
  test('keeps regular characters and escapes the rest as UTF-8', () => {
    expect(formatName('ABCDEF+NotoSans-Regular')).toBe('/ABCDEF+NotoSans-Regular');
    expect(formatName('A B#(/)')).toBe('/A#20B#23#28#2F#29');
    expect(formatName('é')).toBe('/#C3#A9');
  });
});

describe('utf16Hex', () => {
  test('writes UTF-16BE, with surrogate pairs outside the Basic Multilingual Plane', () => {
    expect(utf16Hex('fi')).toBe('00660069');
    expect(utf16Hex('😀')).toBe('D83DDE00');
  });

  test('rejects lone surrogates', () => {
    expect(() => utf16Hex('\ud800')).toThrow();
    expect(() => utf16Hex('a\udc00')).toThrow();
  });
});
