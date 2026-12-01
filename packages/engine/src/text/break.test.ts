import { describe, expect, test } from 'bun:test';
import { join } from 'node:path';
import fc from 'fast-check';
import { breakPoints } from './break';

const source = join(import.meta.dir, '../../../../assets/unicode/17.0.0/LineBreakTest.txt');

/** Unicode's cases: a text, and the offsets a line may end at. */
const cases = (await Bun.file(source).text()).split('\n').flatMap((line) => {
  const [data = ''] = line.split('#');
  const parts = data.trim().split(/\s+/);
  if (parts.length < 2) return [];
  let text = '';
  const breaks: number[] = [];
  for (const part of parts) {
    if (part === '÷') breaks.push(text.length);
    else if (part !== '×') text += String.fromCodePoint(parseInt(part, 16));
  }
  return [{ name: line, text, breaks }];
});

describe('breakPoints', () => {
  test("passes every case of Unicode's line breaking test", () => {
    expect(cases.length).toBeGreaterThan(19_000);
    const wrong = cases.filter(({ text, breaks }) => {
      const found = breakPoints(text).map((point) => point.at);
      return found.join() !== breaks.join();
    });
    expect(wrong.map((failed) => failed.name)).toEqual([]);
  });

  const at = (text: string) => breakPoints(text).map((point) => point.at);

  test('breaks between words, ideographs and syllables, and not within them', () => {
    expect(at('Hello world')).toEqual([6, 11]);
    expect(at('人人生')).toEqual([1, 2, 3]);
    expect(at('नमस्ते दुनिया')).toEqual([7, 13]);
    expect(at('$1,250.00 (due)')).toEqual([10, 15]);
    // South East Asian text needs a dictionary.
    expect(at('มนุษย์ทั้ง')).toEqual([10]);
  });

  test('forces a break after a newline, and not at the end of other text', () => {
    expect(breakPoints('a\nb')).toEqual([
      { at: 2, forced: true },
      { at: 3, forced: false },
    ]);
    expect(breakPoints('a\r\n')).toEqual([{ at: 3, forced: true }]);
    expect(breakPoints('a b').every((point) => !point.forced)).toBe(true);
    expect(breakPoints('')).toEqual([]);
  });

  // Newline characters other than the line feed, which is covered above.
  test.each([
    ['carriage return', '\r'],
    ['line tabulation', '\u000b'],
    ['form feed', '\u000c'],
    ['next line', '\u0085'],
    ['line separator', '\u2028'],
    ['paragraph separator', '\u2029'],
  ])('forces a break after a %s, in the text and at its end', (_, newline) => {
    expect(breakPoints(`a${newline}b`)).toEqual([
      { at: 2, forced: true },
      { at: 3, forced: false },
    ]);
    expect(breakPoints(`a${newline}`)).toEqual([{ at: 2, forced: true }]);
    // A mark after a newline has nothing to combine with.
    expect(breakPoints(`a${newline}\u0301`)[0]).toEqual({ at: 2, forced: true });
  });

  test('treats a lone surrogate as one character', () => {
    expect(at('a\ud800 b')).toEqual([3, 4]);
    expect(at('a \udc00')).toEqual([2, 3]);
    expect(at('\ud800\ud800')).toEqual([2]);
    expect(at('\ud800')).toEqual([1]);
  });

  // Characters that exercise the rules: halves of surrogate pairs, an astral character, marks,
  // joiners, spaces, newlines, digits, signs, quotation marks and brackets.
  const unit = fc.constantFrom(
    ...['\ud800', '\udc00', '𠀀', '\u0301', '\u200d', '\u200b', ' ', '\r', '\n', '1', ',', '$'],
    ...['"', '\u201c', '\u201d', '(', ')', '-', 'a', '人', '\u{1f1e6}', '\u{1f3fd}', '\u05d0'],
  );

  test('counts offsets in UTF-16 units and never splits a character', () => {
    expect(at('𠀀𠀁')).toEqual([2, 4]);
    fc.assert(
      fc.property(fc.string({ unit, maxLength: 40 }), (text) => {
        const found = at(text);
        expect(found).toEqual([...found].sort((a, b) => a - b));
        expect(new Set(found).size).toBe(found.length);
        expect(found.at(-1)).toBe(text.length === 0 ? undefined : text.length);
        for (const offset of found) {
          const code = text.charCodeAt(offset);
          const before = text.charCodeAt(offset - 1);
          const split = before >= 0xd800 && before <= 0xdbff && code >= 0xdc00 && code <= 0xdfff;
          expect(split).toBe(false);
        }
      }),
    );
  });
});
