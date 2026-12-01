import { describe, expect, test } from 'bun:test';
import { join } from 'node:path';
import type { GlyphRun, Paint } from '@pageloom/display-list';
import fc from 'fast-check';
import { type Direction, firstStrong } from './bidi';
import { shapeLine } from './line';
import { createParagraph } from './paragraph';
import { type LoadedFont, loadFont } from './shape';

const root = join(import.meta.dir, '../../../..');
const assets = join(root, 'assets/fonts');
const manifest: { file: string; weight: number }[] = await Bun.file(
  join(assets, 'manifest.json'),
).json();
// Every regular font, so that each corpus sample has one.
const fonts = await Promise.all(
  manifest
    .filter((entry) => entry.weight === 400)
    .map(async ({ file }) =>
      loadFont({ id: file, data: await Bun.file(join(assets, file)).bytes() }),
    ),
);
const failing: Record<string, string> = await Bun.file(
  join(root, 'tests/corpus/expected-failures.json'),
).json();
const directory = join(root, 'tests/corpus/text');
// Symbols are all shared characters, which keep the font before them within a paragraph, so that a
// line of them alone may choose another font.
const samples = await Promise.all(
  [...new Bun.Glob('*.txt').scanSync(directory)]
    .map((file) => file.slice(0, -'.txt'.length))
    .filter((name) => !Object.hasOwn(failing, name) && name !== 'Zsym')
    .sort()
    .map(async (name) => ({
      name,
      text: (await Bun.file(join(directory, `${name}.txt`)).text()).trimEnd(),
    })),
);

const SIZE = 10;
const black: Paint = { kind: 'solid', color: [0, 0, 0] };

/** What a reader of the page would see: fonts, glyphs and where they are. */
const drawn = (runs: GlyphRun[]) =>
  runs.flatMap((run) =>
    Array.from(run.glyphs, (glyph, i) => [
      run.fontId,
      glyph,
      Math.round((run.x[i] as number) * 100) / 100,
      Math.round((run.y[i] as number) * 100) / 100,
    ]),
  );

/** Each line at a width, cut from the paragraph, and the same text shaped on its own. */
function compare(text: string, width: number, direction: Direction, chain: LoadedFont[] = fonts) {
  const paragraph = createParagraph(text, { fonts: chain, size: SIZE, direction });
  for (const line of paragraph.spans(width)) {
    const alone = shapeLine(line.text, { fonts: chain, size: SIZE, x: 0, y: 0, direction });
    const placed = drawn(paragraph.place(line, { x: 0, y: 0, color: black }));
    // What comes before a line's first letter keeps the font of the letter before it, which the line
    // cannot see alone. Where two fonts of the chain are one file, only their names then differ.
    const halved = new Set(chain.map(({ font }) => font)).size < chain.length;
    const seen =
      halved && !/^\p{L}/u.test(line.text)
        ? (glyphs: unknown[][]) => glyphs.map(([, ...rest]) => rest)
        : (glyphs: unknown[][]) => glyphs;
    expect(seen(placed)).toEqual(seen(drawn(alone.runs)));
    expect(line.width).toBeCloseTo(alone.width, 3);
  }
  return paragraph;
}

describe('createParagraph', () => {
  test.each(samples)('cuts lines of $name as shaping each alone does', ({ text }) => {
    const long = `${text} ${text} ${text}`;
    const direction = firstStrong(text);
    const widest = createParagraph(long, { fonts, size: SIZE, direction });
    for (const share of [1, 0.55, 0.31]) {
      const width = Math.max(widest.minWidth, widest.maxWidth * share);
      const paragraph = compare(long, width, direction);
      for (const line of paragraph.spans(width))
        expect(line.width).toBeLessThanOrEqual(width + 0.1);
    }
  });

  // Breaks inside what is shaped together: after a hyphen, and at a zero width space.
  test.each([
    ['kerned letters across hyphens', 'AVAVAV-AVAVAV-ToToTo-WaWaWa', 'ltr'],
    ['ligatures and accents', 'office-affluent-q\u0302ffi-\u00e9fi', 'ltr'],
    ['Arabic joined across a zero width space', 'سلام\u200bعليكم\u200bورحمة', 'rtl'],
    ['Hindi across a hyphen', 'क्षत्रिय-विद्यार्थी-श्रीमान', 'ltr'],
  ] as const)('shapes %s again where it must', (_, text, direction) => {
    const widest = createParagraph(text, { fonts, size: SIZE, direction });
    const lines = compare(text, widest.minWidth, direction).spans(widest.minWidth);
    expect(lines.length).toBeGreaterThan(1);
    compare(text, widest.maxWidth, direction);
  });

  /** The text of each run of each line, from left to right. */
  const order = (text: string, width: number, direction: Direction = 'ltr') => {
    const paragraph = createParagraph(text, { fonts, size: SIZE, direction });
    return paragraph
      .spans(width)
      .map((line) => paragraph.place(line, { x: 0, y: 0, color: black }).map((run) => run.text));
  };
  const widthOf = (text: string) => createParagraph(text, { fonts, size: SIZE }).maxWidth;

  test('orders every line from the bidi levels of the whole paragraph', () => {
    expect(order('abc שלום עולם def', 1000)).toEqual([['abc ', 'שלום עולם', ' ', 'def']]);
    expect(order('abc שלום עולם def', widthOf('abc שלום') + 1)).toEqual([
      ['abc ', 'שלום'],
      ['עולם', ' ', 'def'],
    ]);
    expect(order('אבג abc def', widthOf('אבג abc') + 1, 'rtl')).toEqual([['abc', 'אבג '], ['def']]);
  });

  test('puts spaces that end a line at the end of the paragraph direction', () => {
    const [first] = order('abc אבג\u2003דהו', widthOf('abc אבג\u2003') + 1);
    expect(first).toEqual(['abc ', 'אבג', '\u2003']);
    const [rightToLeft] = order('אבג abc\u2003def', widthOf('אבג abc\u2003') + 1, 'rtl');
    expect(rightToLeft).toEqual(['\u2003', 'abc', 'אבג ']);
  });

  test('does not break at a soft hyphen before it can draw the hyphen', () => {
    const paragraph = createParagraph('a hyphen\u00adation', { fonts, size: SIZE });
    expect(paragraph.lines(paragraph.minWidth)).toEqual(['a', 'hyphen\u00adation']);
  });

  // One font in two, so that a run ends before and after a letter that only the second has.
  const arabic = fonts.find((font) => font.id === 'NotoSansArabic-Regular.ttf') as LoadedFont;
  const halves: LoadedFont[] = [
    { ...arabic, id: 'first', covers: (code) => code !== 0x639 && arabic.covers(code) },
    { ...arabic, id: 'second' },
  ];

  test.each(['بب\u00adعع', 'سلام\u200bعم\u200bعليكم', 'عب\u200bع\u200bبعب\u200bعع'])(
    'shapes lines cut beside a change of font as if alone: %s',
    (text) => {
      const widest = createParagraph(text, { fonts: halves, size: SIZE, direction: 'rtl' });
      for (const share of [0, 0.4, 0.7]) {
        compare(text, Math.max(widest.minWidth, widest.maxWidth * share), 'rtl', halves);
      }
    },
  );

  test('shapes any line of joined text as if alone, with sound clusters', () => {
    // Marks come on a letter: one after a space has no base, and takes the font before the space,
    // which a line alone cannot see.
    const letters = ['ب', 'ع', 'م', 'ل', 'ا', 'سلام', 'ب\u064e', 'ع\u064e'];
    const parts = [...letters, ' ', '\u200b', '\u200d', '\u00ad'];
    fc.assert(
      fc.property(
        fc.array(fc.constantFrom(...parts), { minLength: 1, maxLength: 24 }),
        fc.integer({ min: 1, max: 80 }),
        (chosen, width) => {
          // A letter first, so that every line has the same direction alone.
          const text = `ب${chosen.join('')}`;
          const paragraph = compare(text, width, 'rtl', halves);
          for (const line of paragraph.spans(width)) {
            for (const run of paragraph.place(line, { x: 0, y: 0, color: black })) {
              const clusters = [...run.clusters];
              if (clusters.length > 0) expect(Math.min(...clusters)).toBe(0);
              for (const cluster of clusters) expect(cluster).toBeLessThan(run.text.length);
            }
          }
        },
      ),
      // Lines that start with shared characters, after a letter of the second font.
      {
        numRuns: 500,
        examples: [
          [['\u0639\u064e', '\u200b', '\u200d', ' ', '\u200b', '\u0628'], 1],
          [['\u0628', '\u0639\u064e', ' ', '\u00ad', ' ', '\u0628'], 13],
        ],
      },
    );
  }, 60_000);

  // Rule L1 at the end of a line, where what trails it reads the other way.
  test.each([
    ['a space after an invisible character above U+FFFF', '\u0645\u{e0001} \u200b\u0644aa', 8],
    ['a mark followed by invisible characters', 'a\u2067\u094d\u200c\u200b', 10],
  ])('draws %s once, in the width it measures', (_, text, size) => {
    const paragraph = createParagraph(text, { fonts, size });
    for (const line of paragraph.spans(5)) {
      const alone = shapeLine(line.text, { fonts, size, x: 0, y: 0 });
      const placed = paragraph.place(line, { x: 0, y: 0, color: black });
      expect(drawn(placed)).toEqual(drawn(alone.runs));
      expect(line.width).toBeCloseTo(alone.width, 3);
    }
  });

  test('loses and repeats no text, at any width', () => {
    const words = ['a', 'bb', 'hyphen-ated', 'مرحبا', 'नमस्ते', 'שלום', '12,5', '(x)', '\n', '  '];
    fc.assert(
      fc.property(
        fc.array(fc.constantFrom(...words), { maxLength: 14 }),
        fc.integer({ min: 1, max: 200 }),
        (parts, width) => {
          const text = parts.join(' ');
          const paragraph = createParagraph(text, { fonts, size: SIZE });
          const lines = paragraph.spans(width);
          const shown = lines.map((line) => text.slice(line.start, line.end)).join('');
          const visible = (value: string) => value.replace(/[ \n]/g, '');
          expect(visible(shown)).toBe(visible(text));
          for (const [i, line] of lines.entries()) {
            expect(line.start).toBeGreaterThanOrEqual(lines[i - 1]?.end ?? 0);
            const runs = paragraph.place(line, { x: 0, y: 0, color: black });
            const length = runs.reduce((sum, run) => sum + run.text.length, 0);
            expect(length).toBe(line.text.length);
          }
        },
      ),
      { numRuns: 60 },
    );
  }, 60_000);

  test('breaks where Unicode allows, and makes the widest such part the least width', () => {
    const paragraph = createParagraph('well-known facts', { fonts, size: SIZE });
    expect(paragraph.lines(paragraph.minWidth)).toEqual(['well-', 'known', 'facts']);
    const known = createParagraph('known', { fonts, size: SIZE });
    expect(paragraph.minWidth).toBeCloseTo(known.maxWidth, 1);
  });

  test('is as wide as its widest forced line', () => {
    const two = createParagraph('a\u2028much longer line', { fonts, size: SIZE });
    const long = createParagraph('much longer line', { fonts, size: SIZE });
    expect(two.maxWidth).toBe(long.maxWidth);
    expect(two.lines(1000)).toEqual(['a', 'much longer line']);
  });

  test('refuses a line of another paragraph', () => {
    const a = createParagraph('a', { fonts, size: SIZE });
    const [line] = createParagraph('b', { fonts, size: SIZE }).spans(100);
    if (!line) throw new Error('no line');
    expect(() => a.place(line, { x: 0, y: 0, color: black })).toThrow('not one of this');
  });
});
