import { describe, expect, test } from 'bun:test';
import { Lexer } from './lexer';
import { Budget, DEFAULT_LIMITS } from './limits';
import type { PdfDict, PdfValue } from './value';

const read = (text: string): PdfValue =>
  new Lexer(new TextEncoder().encode(text), 0, new Budget(DEFAULT_LIMITS)).value();
const dict = (v: PdfValue): Map<string, PdfValue> => (v as PdfDict).map;
const str = (v: PdfValue): string => String.fromCharCode(...(v as { bytes: Uint8Array }).bytes);

describe('values', () => {
  test('numbers, words and references', () => {
    expect(read('12')).toBe(12);
    expect(read('-3.5')).toBe(-3.5);
    expect(read('+.5')).toBe(0.5);
    expect(read('5.')).toBe(5);
    expect(read('--5')).toBe(-5);
    expect(read('true')).toBe(true);
    expect(read('null')).toBeNull();
    expect(read('12 0 R')).toEqual({ kind: 'ref', num: 12, gen: 0 });
    expect(read('[1 2 3]')).toEqual([1, 2, 3]);
    expect(read('[1 0 R 2]')).toEqual([{ kind: 'ref', num: 1, gen: 0 }, 2]);
  });

  test('names with escapes, and comments', () => {
    expect(read('/A#20B')).toEqual({ kind: 'name', value: 'A B' });
    expect(read('% note\n/X')).toEqual({ kind: 'name', value: 'X' });
    expect(dict(read('<< /A 1 /B [/C] >>')).get('B')).toEqual([{ kind: 'name', value: 'C' }]);
  });

  test('strings', () => {
    expect(str(read('(a(b)c\\)\\n\\101\\\n)'))).toBe('a(b)c)\nA');
    expect(str(read('<48 65 6C6C 6F>'))).toBe('Hello');
    expect(str(read('<4>'))).toBe('@');
  });

  test('damaged input throws a typed error', () => {
    for (const bad of ['', '(open', '<< /A >>', '<< 1 2 >>', ']', 'foo', '<zz>', '-', '[1 2']) {
      expect(() => read(bad)).toThrow(/./);
    }
  });

  test('nesting is limited', () => {
    expect(() => read('['.repeat(1000))).toThrow('nested too deeply');
    expect(() => read('<<'.repeat(1000))).toThrow();
  });
});
