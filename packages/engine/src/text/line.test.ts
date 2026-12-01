import { describe, expect, test } from 'bun:test';
import { join } from 'node:path';
import type { GlyphRun } from '@pageloom/display-list';
import { checkRun, glyphTexts } from '@pageloom/pdf';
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
const glyphsOf = (runs: GlyphRun[]) =>
  runs.flatMap((run) => {
    const texts = glyphTexts(run);
    return Array.from(run.glyphs, (id, i) => ({ id, text: texts[i] }));
  });
const shaped = (text: string) => glyphsOf(shapeLine(text, { fonts, size: 10, x: 0, y: 0 }).runs);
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

  test('needs no glyph for invisible characters and keeps them with their neighbours', () => {
    expect(parts('a\ufe0f \u0915\ufe0f\u{e0100}')).toEqual([
      ['a\ufe0f ', 'latin', 0],
      ['\u0915\ufe0f\u{e0100}', 'devanagari', 0],
    ]);
    const arabic = fonts.slice(2);
    for (const text of ['\u0645\u202c', '\u2067\u0645\u2069']) {
      expect(itemize(text, arabic).map((run) => [run.start, run.end])).toEqual([[0, text.length]]);
    }
  });

  test('rejects a mark from another font in right-to-left text', () => {
    expect(() => itemize('\u0627\u0301', fonts)).toThrow('right-to-left text needs');
  });

  test('rejects right-to-left characters above U+FFFF', () => {
    for (const text of ['a\u{10800}b', '\u{1ee00}', '\u{10e60}']) {
      expect(() => itemize(text, fonts)).toThrow('not supported yet');
    }
  });

  test('rejects text that no font covers, control characters and lone surrogates', () => {
    expect(() => itemize('a 漢', fonts)).toThrow('no font covers U+6F22');
    expect(() => itemize('a\nb', fonts)).toThrow(TextError);
    expect(() => itemize('a\ud800', fonts)).toThrow(TextError);
  });

  // The text of each script, with runs that differ only in font or direction joined.
  const scripts = (text: string) => {
    const joined: [string, string | undefined][] = [];
    for (const run of itemize(text, fonts)) {
      const part = text.slice(run.start, run.end);
      const last = joined.at(-1);
      if (last && last[1] === run.script) last[0] += part;
      else joined.push([part, run.script]);
    }
    return joined;
  };

  test('gives shared punctuation to a script that uses it', () => {
    // The danda is used by Indic scripts and not by Latin, which comes before it.
    expect(scripts('a।क')).toEqual([
      ['a', 'Latn'],
      ['।क', 'Deva'],
    ]);
    expect(scripts('क। a')).toEqual([
      ['क। ', 'Deva'],
      ['a', 'Latn'],
    ]);
    // With no script that uses it nearby, it takes a preferred one that does.
    expect(scripts('a।b')).toEqual([
      ['a', 'Latn'],
      ['।', 'Deva'],
      ['b', 'Latn'],
    ]);
  });

  test('sets shared characters that stand alone as a preferred script that uses them', () => {
    expect(scripts('॥')).toEqual([['॥', 'Deva']]);
    expect(scripts('1·2')).toEqual([
      ['1', undefined],
      ['·2', 'Latn'],
    ]);
    expect(scripts('12ـ')).toEqual([
      ['12', undefined],
      ['ـ', 'Arab'],
    ]);
    expect(scripts('123')).toEqual([['123', undefined]]);
  });

  test('shapes a mark on a shared character as a script that has the mark', () => {
    // A fatha on a space after Latin text.
    expect(scripts('abc \u0640\u064e')).toEqual([
      ['abc ', 'Latn'],
      ['\u0640\u064e', 'Arab'],
    ]);
  });

  test('prefers the style fonts, then those for the script, then the rest', () => {
    const all = (id: string, serves?: [string, number][]) => ({
      id,
      covers: () => true,
      ...(serves && { serves: new Map(serves) }),
    });
    const only = (id: string) => ({ ...all(id), covers: () => false });
    const chain = [only('primary'), all('latin', [['Latn', 0]]), all('hindi', [['Deva', 0]])];
    const chosen = (text: string, fonts = chain) => itemize(text, fonts).map((run) => run.fontId);
    expect(chosen('क')).toEqual(['hindi']);
    expect(chosen('a')).toEqual(['latin']);
    // A danda alone takes the font of the script it is set as.
    expect(chosen('।')).toEqual(['hindi']);
    // No font serves the script, so the first that has it.
    expect(chosen('ש')).toEqual(['latin']);
    expect(chosen('क', [...chain, all('style')])).toEqual(['style']);
  });

  test('follows the order of each script and the kind of a symbol', () => {
    const font = (id: string, serves: [string, number][]) => ({
      id,
      covers: () => true,
      serves: new Map(serves),
    });
    // The first font is second choice for kana, though first for Han.
    const kana = [
      font('a', [
        ['Hani', 0],
        ['Hira', 1],
      ]),
      font('b', [['Hira', 0]]),
    ];
    expect(itemize('す', kana)[0]?.fontId).toBe('b');
    const symbols = [font('emoji', [['Zsye', 0]]), font('symbols', [['Zsym', 0]])];
    expect(itemize('\u263a', symbols)[0]?.fontId).toBe('symbols');
    expect(itemize('\u{1f600}', symbols)[0]?.fontId).toBe('emoji');
  });

  test('runs cover the text exactly once', () => {
    const alphabet = [...'ab 1(),.कि्षمرلاَ‍'];
    fc.assert(
      fc.property(
        fc.array(fc.constantFrom(...alphabet), { maxLength: 30 }),
        fc.constantFrom('ltr' as const, 'rtl' as const),
        (chars, direction) => {
          const text = chars.join('');
          try {
            const runs = itemize(text, fonts, direction);
            expect(runs.map((run) => text.slice(run.start, run.end)).join('')).toBe(text);
          } catch (error) {
            // A mark whose base is in another font cannot be drawn from right to left.
            expect(String(error)).toContain('right-to-left text needs');
          }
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
    const ids = glyphsOf(line.runs).map((glyph) => glyph.id);
    expect(ids).toEqual(['(', 'a', ')'].map((char) => nominal(0, char) as number));
  });

  test('places runs one after another', () => {
    const line = shapeLine('ab مرحبا cd', { fonts, size: 10, x: 50, y: 20 });
    const xs = line.runs.map((run) => run.x[0] ?? 0);
    expect(xs).toEqual([...xs].sort((a, b) => a - b));
    expect(xs[0]).toBe(50);
    expect(line.width).toBeGreaterThan(30);
  });

  test('draws nothing for invisible characters but keeps them in the text', () => {
    for (const text of ['\u00adab', 'a\u00adb', 'ab\u00ad', '\u0915\u094d\u200c\u0937']) {
      const glyphs = shaped(text);
      expect(glyphs.map((glyph) => glyph.id)).not.toContain(nominal(0, ' ') as number);
      expect(glyphs.map((glyph) => glyph.text ?? '').join('')).toBe(text);
    }
    expect(shaped('\u00ad')).toEqual([]);
  });

  test('returns runs that meet the display list contract', () => {
    const text = '\u00adab नमस्ते مرحبا 12';
    const { runs } = shapeLine(text, { fonts, size: 10, x: 0, y: 0 });
    for (const run of runs) expect(() => checkRun(run)).not.toThrow();
    // From left to right: the digits read before the Arabic word, so they are drawn left of it.
    expect(runs.map((run) => [run.script, run.direction])).toEqual([
      ['Latn', 'ltr'],
      ['Deva', 'ltr'],
      ['Arab', 'ltr'],
      ['Arab', 'rtl'],
    ]);
  });

  test('shapes in the language given and says so', () => {
    const shape = (lang: string) =>
      shapeLine('\u0431', { fonts, size: 10, x: 0, y: 0, lang }).runs[0];
    expect(shape('sr')?.lang).toBe('sr');
    // Serbian has its own form of this Cyrillic letter.
    expect(shape('sr')?.glyphs).not.toEqual(shape('ru')?.glyphs as Uint16Array);
    expect(shapeLine('abc', { fonts, size: 10, x: 0, y: 0 }).runs[0]).not.toHaveProperty('lang');
  });

  test('rejects a cluster too long for the PDF writer', () => {
    expect(() => shaped(`a${'\u0301'.repeat(300)}`)).toThrow(TextError);
  });

  test('rejects duplicate font IDs and bytes that are not a font', () => {
    const [latin] = fonts;
    if (!latin) throw new Error('no font');
    const options = { fonts: [latin, latin], size: 10, x: 0, y: 0 };
    expect(() => shapeLine('a', options)).toThrow('same ID');
    for (const data of [new Uint8Array(), new Uint8Array(100)]) {
      expect(() => loadFont({ id: 'bad', data })).toThrow('not a font file');
    }
  });

  test('returns nothing for an empty line', () => {
    expect(shapeLine('', { fonts, size: 10, x: 0, y: 0 })).toEqual({ runs: [], width: 0 });
  });
});
