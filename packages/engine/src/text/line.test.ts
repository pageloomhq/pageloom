import { describe, expect, test } from 'bun:test';
import { join } from 'node:path';
import fc from 'fast-check';
import { embeddingLevels, visualOrder } from './bidi';
import { TextError } from './error';
import { itemize } from './itemize';
import { shapeLine } from './line';
import { loadFont } from './shape';

const assets = join(import.meta.dir, '../../../../assets/fonts');
const load = async (id: string, file: string) =>
  loadFont({ id, data: await Bun.file(join(assets, file)).bytes() });
const fonts = [
  await load('latin', 'NotoSans-Regular.ttf'),
  await load('devanagari', 'NotoSansDevanagari-Regular.ttf'),
  await load('arabic', 'NotoSansArabic-Regular.ttf'),
];

const parts = (text: string, direction: 'ltr' | 'rtl' = 'ltr') =>
  itemize(text, fonts, direction).map((run) => [
    text.slice(run.start, run.end),
    run.fontId,
    run.level,
  ]);
const shaped = (text: string) =>
  shapeLine(text, { fonts, size: 10, x: 0, y: 0 }).runs.flatMap((run) => run.glyphs);
const nominal = (fontIndex: number, char: string) =>
  fonts[fontIndex]?.font.nominalGlyph(char.codePointAt(0) ?? 0);

describe('itemize', () => {
  test('splits by script and font, keeping shared characters with the text before', () => {
    expect(parts('Hi नमस्ते, مرحبا')).toEqual([
      ['Hi ', 'latin', 0],
      ['नमस्ते, ', 'devanagari', 0],
      ['مرحبا', 'arabic', 1],
    ]);
  });

  test('gives digits inside Arabic their own left-to-right run', () => {
    expect(parts('رقم 120 هنا', 'rtl')).toEqual([
      ['رقم ', 'arabic', 1],
      ['120', 'arabic', 2],
      [' هنا', 'arabic', 1],
    ]);
  });

  test('keeps a joiner and a mark with their base', () => {
    expect(parts('क्‍ष q̂')).toEqual([
      ['क्‍ष ', 'devanagari', 0],
      ['q̂', 'latin', 0],
    ]);
  });

  test('splits a mark from its base only if no font has both', () => {
    expect(parts('a\u064e')).toEqual([
      ['a', 'latin', 0],
      // The bidi algorithm gives a mark the level of its base.
      ['\u064e', 'arabic', 0],
    ]);
  });

  test('rejects text that no font covers, control characters and lone surrogates', () => {
    expect(() => itemize('a 漢', fonts)).toThrow('no font covers U+6F22');
    expect(() => itemize('a\nb', fonts)).toThrow(TextError);
    expect(() => itemize('a\ud800', fonts)).toThrow(TextError);
  });

  test('runs cover the text exactly once', () => {
    const alphabet = [...'ab 1(),.कि्षمرلاَ‍'];
    fc.assert(
      fc.property(
        fc.array(fc.constantFrom(...alphabet), { maxLength: 30 }),
        fc.constantFrom('ltr' as const, 'rtl' as const),
        (chars, direction) => {
          const text = chars.join('');
          const runs = itemize(text, fonts, direction);
          expect(runs.map((run) => text.slice(run.start, run.end)).join('')).toBe(text);
        },
      ),
    );
  });
});

describe('bidi', () => {
  test('orders runs from left to right by level', () => {
    const runs = [0, 1, 2, 1, 0].map((level, id) => ({ id, level }));
    expect(visualOrder(runs).map((run) => run.id)).toEqual([0, 3, 2, 1, 4]);
  });

  test('gives trailing spaces the paragraph level', () => {
    expect([...embeddingLevels('مرحبا  ', 'ltr')]).toEqual([1, 1, 1, 1, 1, 0, 0]);
  });
});

describe('shapeLine', () => {
  test('draws the Hindi pre-base matra first, with the cluster text on it', () => {
    const [first, second] = shaped('कि');
    expect(second?.id).toBe(nominal(1, 'क') as number);
    expect(first?.text).toBe('कि');
    expect(second?.text).toBeUndefined();
  });

  test('forms a Hindi conjunct', () => {
    const glyphs = shaped('क्ष');
    expect(glyphs).toHaveLength(1);
    expect(glyphs[0]?.text).toBe('क्ष');
  });

  test('joins Arabic letters and draws them right to left', () => {
    const glyphs = shaped('سلم');
    const texts = glyphs.flatMap((glyph) => glyph.text ?? []);
    expect(texts).toEqual(['م', 'ل', 'س']);
    expect(glyphs.map((glyph) => glyph.id)).not.toContain(nominal(2, 'س') as number);
  });

  test('keeps all characters of a lam-alef', () => {
    const texts = shaped('لا').flatMap((glyph) => glyph.text ?? []);
    expect(texts.reverse().join('')).toBe('لا');
  });

  test('mirrors brackets in right-to-left text', () => {
    const line = shapeLine('(a)', { fonts, size: 10, x: 0, y: 0, direction: 'rtl' });
    const ids = line.runs.flatMap((run) => run.glyphs.map((glyph) => glyph.id));
    expect(ids).toEqual(['(', 'a', ')'].map((char) => nominal(0, char) as number));
  });

  test('places runs one after another', () => {
    const line = shapeLine('ab مرحبا cd', { fonts, size: 10, x: 50, y: 20 });
    const xs = line.runs.map((run) => run.glyphs[0]?.x ?? 0);
    expect(xs).toEqual([...xs].sort((a, b) => a - b));
    expect(xs[0]).toBe(50);
    expect(line.width).toBeGreaterThan(30);
  });

  test('returns nothing for an empty line', () => {
    expect(shapeLine('', { fonts, size: 10, x: 0, y: 0 })).toEqual({ runs: [], width: 0 });
  });
});
