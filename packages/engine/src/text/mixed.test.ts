import { describe, expect, test } from 'bun:test';
import { join } from 'node:path';
import type { GlyphRun, Paint } from '@pageloom/display-list';
import fc from 'fast-check';
import { embeddingLevels } from './bidi';
import { type Coverage, itemize } from './itemize';
import { createParagraph, type ParagraphSpan } from './paragraph';
import { loadFont } from './shape';

const assets = join(import.meta.dir, '../../../../assets/fonts');
const load = async (file: string) =>
  loadFont({ id: file, data: await Bun.file(join(assets, file)).bytes() });
const latin = await load('NotoSans-Regular.ttf');
const bold = await load('NotoSans-Bold.ttf');
const arabic = await load('NotoSansArabic-Regular.ttf');
const regular = [latin, arabic];
const heavy = [bold, arabic];

const black: Paint = { kind: 'solid', color: [0, 0, 0] };
const red: Paint = { kind: 'solid', color: [1, 0, 0] };

/** A paragraph from parts, each with its own settings over 10 pt regular black. */
function set(parts: [string, Partial<ParagraphSpan>?][], direction: 'ltr' | 'rtl' = 'ltr') {
  let end = 0;
  const spans = parts.map(([text, change]): ParagraphSpan => {
    end += text.length;
    return { end, fonts: regular, size: 10, color: black, ...change };
  });
  const text = parts.map(([part]) => part).join('');
  const paragraph = createParagraph(text, { fonts: regular, size: 10, direction, spans });
  const place = (width = 1000) =>
    paragraph.spans(width).map((line) => paragraph.place(line, { x: 0, y: 0, color: black }));
  return { text, paragraph, place };
}
const glyphs = (runs: GlyphRun[]) => runs.flatMap((run) => [...run.glyphs]);
const places = (runs: GlyphRun[]) => runs.flatMap((run) => [...run.x]);
const summary = (runs: GlyphRun[]) => runs.map((run) => [run.text, run.fontId, run.size]);

describe('mixed styles', () => {
  test('sets each part in its own font and size', () => {
    const { place } = set([['ab '], ['cd', { fonts: heavy }], [' ef', { size: 20 }]]);
    expect(summary(place()[0] ?? [])).toEqual([
      ['ab ', latin.id, 10],
      ['cd', bold.id, 10],
      [' ef', latin.id, 20],
    ]);
  });

  test('places each run after the one before it', () => {
    const parts: [string, Partial<ParagraphSpan>?][] = [['ab'], ['cd', { size: 20 }], ['ef']];
    const { paragraph } = set(parts);
    const width = (text: string, size: number) =>
      createParagraph(text, { fonts: regular, size }).maxWidth;
    const sum = width('ab', 10) + width('cd', 20) + width('ef', 10);
    expect(paragraph.maxWidth).toBeCloseTo(sum, 1);
  });

  test('keeps shaping across a change of colour only', () => {
    for (const [a, b] of [
      ['AV', 'AV'],
      ['مر', 'حبا'],
    ] as const) {
      const one = set([[a + b]]).place()[0] ?? [];
      const two = set([[a], [b, { color: red }]]).place()[0] ?? [];
      expect(two.map((run) => run.color)).toContainEqual(red);
      expect(glyphs(two)).toEqual(glyphs(one));
      expect(places(two)).toEqual(places(one));
    }
  });

  test('joins Arabic letters across a change of font', () => {
    const whole = set([['مرحبا']]).place()[0] ?? [];
    const cut = set([['مر'], ['حبا', { size: 10.5 }]]).place()[0] ?? [];
    expect(glyphs(cut)).toEqual(glyphs(whole));
  });

  test.each([
    ['a ligature', 'of', 'fice'],
    ['a letter and its mark', 'cafe', '\u0301 au'],
  ])('gives %s the style of its first character', (_, a, b) => {
    const one = set([[a + b]]).place()[0] ?? [];
    const two = set([[a], [b, { color: red }]]).place()[0] ?? [];
    expect(glyphs(two)).toEqual(glyphs(one));
    // The cluster that starts in the first part stays with it.
    expect(two[0]?.color).toEqual(black);
    expect(two[0]?.text.length).toBeGreaterThan(a.length);
    expect(two.map((run) => run.text).join('')).toBe(a + b);
  });

  test('shapes a mark with its letter although its size differs', () => {
    const line = set([['e'], ['\u0301', { size: 20 }]]).place()[0] ?? [];
    expect(summary(line)).toEqual([['e\u0301', latin.id, 10]]);
  });

  test.each(['\u{200f}', '\u{e0001}', '\u{e0100}'])(
    'takes the colour from the letter after the invisible %j',
    (invisible) => {
      const line = set([[invisible, { color: red }], ['ab']]).place()[0] ?? [];
      expect(line.map((run) => [run.text, run.color])).toEqual([[`${invisible}ab`, black]]);
    },
  );

  test('colours each letter of a paragraph that reads from the right', () => {
    const line =
      set([['\u{645}\u{631} ', { color: red }], ['\u{62d}\u{628}']], 'rtl').place()[0] ?? [];
    expect(line.map((run) => [run.text, run.color])).toEqual([
      ['\u{62d}\u{628}', black],
      ['\u{645}\u{631} ', red],
    ]);
  });

  test('orders styled right-to-left text from the left', () => {
    const line =
      set([['ab '], ['مرحبا ', { color: red }], ['عالم', { size: 12 }]]).place()[0] ?? [];
    expect(line.map((run) => run.text)).toEqual(['ab ', 'عالم', 'مرحبا ']);
    const x = places(line);
    expect(Math.min(...(line[1]?.x ?? []))).toBeLessThan(Math.min(...(line[2]?.x ?? [])));
    expect(x.every(Number.isFinite)).toBe(true);
  });

  test('breaks lines across parts and keeps each style', () => {
    const { paragraph, place, text } = set([['alpha be'], ['ta gamma', { fonts: heavy }]]);
    const width = paragraph.minWidth;
    const lines = paragraph.spans(width);
    expect(lines.map((line) => line.text)).toEqual(['alpha', 'beta', 'gamma']);
    expect(lines.map((line) => text.slice(line.start, line.end))).toEqual([
      'alpha',
      'beta',
      'gamma',
    ]);
    expect(place(width).map((runs) => runs.map((run) => run.fontId))).toEqual([
      [latin.id],
      [latin.id, bold.id],
      [bold.id],
    ]);
  });

  test('makes only the line with larger text taller', () => {
    const { paragraph } = set([['aa\nbb '], ['cc', { size: 20 }], ['\ndd']]);
    const [first, second, third] = paragraph.spans(1000);
    expect(second?.height).toBeCloseTo((first?.height ?? 0) * 2, 6);
    expect(second?.baseline).toBeCloseTo((first?.baseline ?? 0) * 2, 6);
    expect(third?.height).toBeCloseTo(first?.height ?? 0, 6);
    expect(third?.y).toBeCloseTo((first?.height ?? 0) * 3, 6);
    expect(paragraph.height(1000)).toBeCloseTo((first?.height ?? 0) * 4, 6);
  });

  test('makes a line of smaller text lower', () => {
    const { paragraph } = set([['aa\n'], ['bb', { size: 5 }]]);
    const [first, second] = paragraph.spans(1000);
    expect(second?.height).toBeCloseTo((first?.height ?? 0) / 2, 6);
  });

  test('shapes an invisible character with the letter after it, in that letter\u2019s font', () => {
    const line = set([['\u200f', { fonts: heavy, size: 20 }], ['a']]).place()[0] ?? [];
    expect(summary(line)).toEqual([['\u200fa', latin.id, 10]]);
  });

  test('marks each run with its language', () => {
    const line =
      set([
        ['ab ', { lang: 'en' }],
        ['cd', { lang: 'de' }],
      ]).place()[0] ?? [];
    expect(line.map((run) => run.lang)).toEqual(['en', 'de']);
  });

  test('keeps all the text, and sets it the same every time', () => {
    const part = fc.record({
      text: fc.string({
        // Marks come with a letter that one font has too: other such pairs are rejected from the right.
        unit: fc.constantFrom(
          'a',
          'V',
          'f',
          'i',
          ' ',
          '-',
          '\n',
          'e\u0301',
          'م\u064e',
          'ل',
          '1',
          '\u200f',
        ),
        minLength: 1,
        maxLength: 6,
      }),
      size: fc.constantFrom(8, 10, 14),
      color: fc.constantFrom(black, red),
      fonts: fc.constantFrom(regular, heavy),
    });
    fc.assert(
      fc.property(
        fc.array(part, { minLength: 1, maxLength: 8 }),
        fc.constantFrom('ltr' as const, 'rtl' as const),
        fc.integer({ min: 20, max: 200 }),
        (parts, direction, width) => {
          const input = parts.map(({ text, ...style }): [string, Partial<ParagraphSpan>] => [
            text,
            style,
          ]);
          const first = set(input, direction);
          const lines = first.paragraph.spans(width);
          const placed = first.place(width);
          for (const [i, line] of lines.entries()) {
            const drawn = (placed[i] ?? []).reduce((sum, run) => sum + run.text.length, 0);
            expect(drawn).toBe(line.text.length);
          }
          expect(set(input, direction).place(width)).toEqual(placed);
          const plain = input.map(([text, style]): [string, Partial<ParagraphSpan>] => [
            text,
            { ...style, color: black },
          ]);
          const uncoloured = set(plain, direction).place(width);
          expect(uncoloured.map(glyphs)).toEqual(placed.map(glyphs));
          expect(uncoloured.map(places)).toEqual(placed.map(places));
        },
      ),
      { numRuns: 200, seed: 12 },
    );
  });
});

describe('right-to-left characters above U+FFFF', () => {
  const levels = (text: string, direction: 'ltr' | 'rtl' = 'ltr') => [
    ...embeddingLevels(text, direction),
  ];
  // Phoenician is R, Adlam AL, a Rumi digit AN.
  test.each([
    ['\u{10900}', 'א'],
    ['\u{1e900}', 'ا'],
    ['\u{10e60}', '٠'],
  ])('orders %s as its class says', (astral, same) => {
    for (const direction of ['ltr', 'rtl'] as const) {
      const expected = levels(`a 1 ${same}${same} 2 b`, direction);
      expect(levels(`a 1 ${astral} 2 b`, direction)).toEqual(expected);
    }
  });

  test('puts them in right-to-left runs', () => {
    const all: Coverage = { id: 'all', covers: () => true };
    expect(itemize('ab \u{10900}\u{10901}', [all])).toMatchObject([
      { start: 0, end: 3, level: 0, script: 'Latn' },
      { start: 3, end: 7, level: 1, script: 'Phnx' },
    ]);
  });
});
