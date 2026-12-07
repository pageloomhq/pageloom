// Letter spacing, justification, indents and paragraph spacing (adr/0021).
import { describe, expect, test } from 'bun:test';
import { join } from 'node:path';
import type { GlyphRun, Paint } from '@pageloom/display-list';
import fc from 'fast-check';
import type { ResolvedStyle, TextContent } from '../contracts/text';
import { TextError } from './error';
import { createParagraph, type ParagraphSpan, type ParagraphStyle } from './paragraph';
import { createTextService } from './service';
import { type LoadedFont, loadFont } from './shape';

const assets = join(import.meta.dir, '../../../../assets/fonts');
const load = async (file: string) =>
  loadFont({ id: file, data: await Bun.file(join(assets, file)).bytes() });
const latin = await load('NotoSans-Regular.ttf');
const arabic = await load('NotoSansArabic-Regular.ttf');
const hebrew = await load('NotoSansHebrew-Regular.ttf');
const fonts = [latin, arabic, hebrew];
const black: Paint = { kind: 'solid', color: [0, 0, 0] };

type Settings = Omit<ParagraphStyle, 'fonts' | 'size'>;

/** A 10 pt paragraph, with the same letter spacing throughout. */
function set(text: string, { letterSpacing = 0, ...settings }: Settings & Spacing = {}) {
  const spans: ParagraphSpan[] = [{ end: text.length, fonts, size: 10, letterSpacing }];
  const paragraph = createParagraph(text, { fonts, size: 10, spans, ...settings });
  const place = (width = 1000) =>
    paragraph.spans(width).map((line) => paragraph.place(line, { x: 0, y: 0, color: black }));
  return { paragraph, place };
}
type Spacing = { letterSpacing?: number };

/** The advance of each glyph in font units, by font and glyph. */
const advance = (font: LoadedFont, glyph: number) => font.font.glyphHAdvance(glyph);

/** Where the ink and room of a placed line start and end. For text without offsets. */
function extent(runs: GlyphRun[]): [number, number] {
  let left = Number.POSITIVE_INFINITY;
  let right = Number.NEGATIVE_INFINITY;
  for (const run of runs) {
    const font = fonts.find(({ id }) => id === run.fontId) as LoadedFont;
    for (const [i, glyph] of run.glyphs.entries()) {
      const x = run.x[i] as number;
      left = Math.min(left, x);
      right = Math.max(right, x + (advance(font, glyph) * run.size) / font.unitsPerEm);
    }
  }
  return [left, right];
}
/** Checks that each line is drawn from its left edge to its measured width. */
function flush({ paragraph, place }: ReturnType<typeof set>, width = 1000) {
  const placed = place(width);
  for (const [i, line] of paragraph.spans(width).entries()) {
    const [left, right] = extent(placed[i] ?? []);
    expect(left).toBeCloseTo(0, 2);
    expect(right).toBeCloseTo(line.width, 2);
  }
}
/** `long` words after `text`, and a width that puts the last on a line of its own. */
function wrapped(text: string, settings: Settings & Spacing) {
  const long = settings.direction === 'rtl' ? 'cccccccccccccccccc' : '\u05d2'.repeat(18);
  const width = set(long, settings).paragraph.maxWidth + 3;
  return [set(`${text} ${long}`, settings), width] as const;
}
const places = (runs: GlyphRun[]) => runs.flatMap((run) => [...run.x]);
const glyphCount = (runs: GlyphRun[]) => runs.reduce((sum, run) => sum + run.glyphs.length, 0);
const hebrewWords = 'שלום עולם';

describe('letter spacing', () => {
  test('goes between clusters and not after the last one', () => {
    const plain = set('abc').paragraph.maxWidth;
    expect(set('abc', { letterSpacing: 2 }).paragraph.maxWidth).toBeCloseTo(plain + 4, 1);
    const [before, after] = [set('abc'), set('abc', { letterSpacing: 2 })].map(({ place }) =>
      places(place()[0] ?? []),
    );
    expect(after?.map((x, i) => x - (before?.[i] ?? 0))).toEqual([0, 2, 4]);
  });

  test('counts once for a letter and its mark', () => {
    const text = 'q́q';
    const plain = set(text).paragraph.maxWidth;
    expect(set(text, { letterSpacing: 3 }).paragraph.maxWidth).toBeCloseTo(plain + 3, 1);
  });

  test('keeps a line that reads from the right flush on both sides', () => {
    const { paragraph, place } = set(hebrewWords, { letterSpacing: 2, direction: 'rtl' });
    const plain = set(hebrewWords, { direction: 'rtl' });
    const gaps = [...hebrewWords].length - 1;
    expect(paragraph.maxWidth).toBeCloseTo(plain.paragraph.maxWidth + 2 * gaps, 1);
    const [left, right] = extent(place()[0] ?? []);
    expect(left).toBeCloseTo(0, 3);
    expect(right).toBeCloseTo(paragraph.spans(1000)[0]?.width ?? 0, 3);
  });

  test.each([
    ['ltr', `ab ${hebrewWords}`],
    ['rtl', `${hebrewWords} ab`],
  ] as const)('ends flush where a %s line ends against its direction', (direction, text) => {
    const { paragraph, place } = set(text, { letterSpacing: 2, direction });
    const [left, right] = extent(place()[0] ?? []);
    expect(left).toBeCloseTo(0, 3);
    expect(right).toBeCloseTo(paragraph.spans(1000)[0]?.width ?? 0, 3);
  });

  test.each([
    ['ltr', `${hebrewWords} ab`],
    ['rtl', `ab ${hebrewWords}`],
    ['rtl', 'a\u05d0a'],
    ['ltr', '\u05d0 12 \u05d1'],
  ] as const)('stays flush where a %s line starts against its direction', (direction, text) => {
    const { paragraph, place } = set(text, { letterSpacing: 2, direction });
    const [left, right] = extent(place()[0] ?? []);
    expect(left).toBeCloseTo(0, 3);
    expect(right).toBeCloseTo(paragraph.spans(1000)[0]?.width ?? 0, 3);
  });

  test.each([
    ['ltr', 'ab \u05d0\u2003'],
    ['rtl', '\u05d0\u05d1 ab\u2003'],
  ] as const)('ends a %s line flush where a wide space ends it', (direction, text) => {
    const [paragraph, width] = wrapped(text, { direction, letterSpacing: 3 });
    expect(paragraph.paragraph.spans(width)).toHaveLength(2);
    flush(paragraph, width);
  });

  test('ends a line flush where a wide space shares a cluster with an invisible character', () => {
    flush(set('\u200f \u200f\u2003', { letterSpacing: 2 }));
  });

  test('ends a line flush where only invisible characters end it', () => {
    flush(set('\u00ad\u05d0', { letterSpacing: 2 }));
    flush(set('a\u200f\u05d0\u200b', { letterSpacing: 2 }));
  });

  test('finds the end of a long line against its direction in good time', () => {
    const word = '\u05d0\u05d1 ';
    const text = word.repeat(4000);
    const spans = Array.from({ length: 4000 }, (_, i) => ({
      end: (i + 1) * word.length,
      fonts,
      size: 10,
      letterSpacing: 1,
      lang: i % 2 ? 'he' : 'yi',
    }));
    const started = performance.now();
    createParagraph(text, { fonts, size: 10, spans }).spans(1e9);
    // About 0.3 s here and 1.5 s on a shared runner; a line that took quadratic time would take far longer.
    expect(performance.now() - started).toBeLessThan(5000);
  });

  test('leaves joined scripts as they are', () => {
    const text = 'مرحبا';
    const plain = set(text, { direction: 'rtl' });
    const spaced = set(text, { direction: 'rtl', letterSpacing: 2 });
    expect(spaced.place()).toEqual(plain.place());
    expect(spaced.paragraph.maxWidth).toBe(plain.paragraph.maxWidth);
  });

  test('ends ligatures', () => {
    const drawn = (letterSpacing: number) =>
      glyphCount(set('ffi', { letterSpacing }).place()[0] ?? []);
    expect(drawn(0)).toBeLessThan(3);
    expect(drawn(1)).toBe(3);
  });

  test('breaks lines at the spaced width', () => {
    const width = set('aaa bbb').paragraph.maxWidth;
    expect(set('aaa bbb').paragraph.lines(width)).toHaveLength(1);
    expect(set('aaa bbb', { letterSpacing: 1 }).paragraph.lines(width)).toEqual(['aaa', 'bbb']);
  });
});

describe('justification', () => {
  const text = 'aa bb cc dd ee';

  test('stretches spaces so that a line ends at the right edge', () => {
    const { paragraph, place } = set(text, { justify: true });
    const width = set('aa bb cc').paragraph.maxWidth + 6;
    const [first, last] = paragraph.spans(width);
    expect(first?.text).toBe('aa bb cc');
    expect(first?.width).toBe(width);
    const [stretched] = place(width);
    expect(extent(stretched ?? [])[1]).toBeCloseTo(width, 3);
    // Both spaces grow alike: the second word moves by half the room, the third by all of it.
    const [plain] = set(text).place(width);
    const moved = places(stretched ?? []).map((x, i) => x - (places(plain ?? [])[i] ?? 0));
    const room = width - (set(text).paragraph.spans(width)[0]?.width ?? 0);
    expect(moved[3]).toBeCloseTo(room / 2, 3);
    expect(moved.at(-1)).toBeCloseTo(room, 3);
    // The last line stays as it is.
    expect(last?.width).toBeLessThan(width);
    expect(place(width)[1]).toEqual(set(text).place(width)[1]);
  });

  test('stretches no line before a forced break', () => {
    const { paragraph } = set('aa bb\ncc dd', { justify: true });
    expect(paragraph.spans(1000).map((line) => line.width)).toEqual(
      set('aa bb\ncc dd')
        .paragraph.spans(1000)
        .map((line) => line.width),
    );
  });

  test('stretches a no-break space like any other', () => {
    const { paragraph, place } = set('aa bb cccccccc', { justify: true });
    const width = paragraph.minWidth + 4;
    expect(paragraph.spans(width)[0]?.width).toBe(width);
    expect(extent(place(width)[0] ?? [])[1]).toBeCloseTo(width, 3);
  });

  test.each(['ltr', 'rtl'] as const)(
    'does not stretch a space that starts a %s line',
    (direction) => {
      const { paragraph, place } = set('\u00a0aa bb cccccccc', { justify: true, direction });
      const width = set('cccccccc').paragraph.maxWidth;
      expect(paragraph.spans(width)[0]?.text).toBe('\u00a0aa bb');
      const [left, right] = extent(place(width)[0] ?? []);
      expect(left).toBeCloseTo(0, 3);
      expect(right).toBeCloseTo(width, 3);
    },
  );

  test('does not stretch a space that ends a line', () => {
    const { paragraph, place } = set('aa bb\u00a0 cccccccc', { justify: true });
    const width = set('cccccccc').paragraph.maxWidth;
    const [first] = paragraph.spans(width);
    expect(first?.text).toBe('aa bb\u00a0');
    expect(extent(place(width)[0] ?? [])[1]).toBeCloseTo(width, 3);
  });

  test.each([
    [
      'rtl',
      '\u0645\u06cc\u200c \u0647\u0627 \u0628\u0628\u0628\u0628\u0628\u0628\u0628\u0628\u0628\u0628',
    ],
    [
      'rtl',
      '\u05d0\u05d1\u200f \u05d2\u05d3 \u05d4\u05d5\u05d6\u05d7\u05d8\u05d9\u05db\u05dc\u05de',
    ],
    ['ltr', '\u200b aabb cccccccccc'],
    ['ltr', 'aa bb \u200bcccccccccc'],
    ['ltr', 'aa\u200c bb cccccccccc'],
  ] as const)('fills a %s line with invisible characters beside its spaces', (direction, text) => {
    const settings = { justify: true, direction };
    const last = text.slice(text.lastIndexOf(' ') + 1);
    const width = set(last, settings).paragraph.maxWidth + 3;
    const paragraph = set(text, settings);
    expect(paragraph.paragraph.spans(width).length).toBeGreaterThan(1);
    flush(paragraph, width);
  });

  test('does not stretch a space that bidi leaves at the edge before a wide one', () => {
    const settings = { justify: true, direction: 'rtl' as const };
    const width = set('aa', settings).paragraph.maxWidth + 11;
    flush(set('a\u00a0\u2003aa', settings), width);
  });

  test.each(['a\u200f 1 aaaaaaaa', 'a\u200f\u00a0\u05d0 aaaaaaaa'])(
    'does not stretch a space that bidi draws at the edge, in %j',
    (text) => {
      const width = set('aaaaaaaa', { justify: true }).paragraph.maxWidth + 3;
      flush(set(text, { justify: true }), width);
    },
  );

  test('leaves a line without spaces at the start', () => {
    const { paragraph } = set('aaaa bbbbbbbb', { justify: true });
    const width = paragraph.minWidth + 1;
    expect(paragraph.spans(width)[0]?.width).toBeLessThan(width);
  });

  test('fills a line that reads from the right', () => {
    const long = `${hebrewWords} ${hebrewWords}`;
    const { paragraph, place } = set(long, { justify: true, direction: 'rtl' });
    const width = set(hebrewWords, { direction: 'rtl' }).paragraph.maxWidth + 5;
    expect(paragraph.spans(width)[0]?.width).toBe(width);
    const [left, right] = extent(place(width)[0] ?? []);
    expect(left).toBeCloseTo(0, 3);
    expect(right).toBeCloseTo(width, 3);
  });
});

describe('first line indent', () => {
  test('takes room from the first line only', () => {
    const width = set('aa bb').paragraph.maxWidth;
    const text = 'aa bb cc dd';
    expect(set(text).paragraph.lines(width)).toEqual(['aa bb', 'cc dd']);
    expect(set(text, { firstIndent: 5 }).paragraph.lines(width)).toEqual(['aa', 'bb cc', 'dd']);
  });

  test('gives the first line more room where it hangs', () => {
    const width = set('aa').paragraph.maxWidth;
    const { paragraph } = set('aa bb cc', { firstIndent: -set(' bb').paragraph.maxWidth - 5 });
    expect(paragraph.lines(width)).toEqual(['aa bb', 'cc']);
  });

  test('is not repeated after a forced break', () => {
    const width = set('aa bb').paragraph.maxWidth;
    expect(set('aa\naa bb', { firstIndent: 5 }).paragraph.lines(width)).toEqual(['aa', 'aa bb']);
  });

  test('is left out of both widths where the first line is empty', () => {
    const plain = set('\nab').paragraph;
    const indented = set('\nab', { firstIndent: 500 }).paragraph;
    expect([indented.minWidth, indented.maxWidth]).toEqual([plain.minWidth, plain.maxWidth]);
  });

  test('counts in the widths of the paragraph', () => {
    const plain = set('aaaa bb').paragraph;
    const indented = set('aaaa bb', { firstIndent: 7 }).paragraph;
    expect(indented.minWidth).toBeCloseTo(plain.minWidth + 7, 1);
    expect(indented.maxWidth).toBeCloseTo(plain.maxWidth + 7, 1);
  });
});

const style: ResolvedStyle = {
  font: 'f',
  weight: 400,
  italic: false,
  size: 10,
  color: black,
  lineHeight: 1,
  letterSpacing: 0,
  align: 'start',
  direction: 'ltr',
};
const service = createTextService(() => fonts);
const content = (text: string, change: Partial<ResolvedStyle> = {}): TextContent => {
  const own = { ...style, ...change };
  return { runs: [{ text, style: own }], style: own };
};
const edges = (text: string, change: Partial<ResolvedStyle>, width = 100) =>
  service.layout(content(text, change), width).lines.map((line) => extent(line.runs));

describe('paragraph settings', () => {
  test('indents lines from the start and the end', () => {
    const indent = { start: 10, end: 20, firstLine: 5 };
    const text = 'aaa bbb ccc ddd eee fff';
    const lines = edges(text, { indent });
    expect(lines.length).toBeGreaterThan(1);
    expect(lines.map(([left]) => left)).toEqual([15, ...lines.slice(1).map(() => 10)]);
    for (const [, right] of edges(text, { indent, align: 'end' })) {
      expect(right).toBeCloseTo(80, 3);
    }
    const justified = edges(text, { indent, align: 'justify' });
    for (const [, right] of justified.slice(0, -1)) expect(right).toBeCloseTo(80, 3);
  });

  test('takes the right side as the start of text that reads from the right', () => {
    const indent = { start: 10, end: 20, firstLine: 5 };
    const text = Array(8).fill(hebrewWords).join(' ');
    const lines = edges(text, { indent, direction: 'rtl' });
    expect(lines.length).toBeGreaterThan(1);
    for (const [i, [, right]] of lines.entries()) expect(right).toBeCloseTo(i ? 90 : 85, 3);
    const justified = edges(text, { indent, direction: 'rtl', align: 'justify' });
    for (const [i, [left, right]] of justified.slice(0, -1).entries()) {
      expect(left).toBeCloseTo(20, 3);
      expect(right).toBeCloseTo(i ? 90 : 85, 3);
    }
  });

  test('hangs the first line before the others', () => {
    const lines = edges('aaa bbb ccc ddd eee fff ggg', { indent: { start: 12, hanging: 8 } });
    expect(lines.map(([left]) => left)).toEqual([4, ...lines.slice(1).map(() => 12)]);
  });

  test('measures with the indents', () => {
    const plain = service.measure(content('aaaa bb'));
    const indent = { start: 10, end: 20, firstLine: 5 };
    const wide = service.measure(content('aaaa bb', { indent }));
    expect(wide.min).toBeCloseTo(plain.min + 35, 1);
    expect(wide.max).toBeCloseTo(plain.max + 35, 1);
  });

  test.each([
    ['both a first line and a hanging indent', { start: 10, firstLine: 2, hanging: 2 }],
    ['a first line outside the box', { start: 2, firstLine: -3 }],
    ['a hanging line outside the box', { hanging: 1 }],
    ['indents wider than the box', { start: 60, end: 60 }],
  ])('rejects %s', (_, indent) => {
    expect(() => service.layout(content('a', { indent }), 100)).toThrow(TextError);
  });

  test('says that it is the indents that leave no room', () => {
    const indent = { start: 20 };
    expect(() => service.layout(content('', { indent }), 19)).toThrow('indents');
  });

  test('rejects spacing that closes up more than a quarter of the size', () => {
    expect(() => service.measure(content('abc', { letterSpacing: -2.5 }))).not.toThrow();
    expect(() => service.measure(content('abc', { letterSpacing: -2.6 }))).toThrow('spacing');
  });

  test('adds the space before and after to the height', () => {
    const plain = service.layout(content('aa\nbb'), 100);
    const spaced = service.layout(content('aa\nbb', { spaceBefore: 4, spaceAfter: 6 }), 100);
    expect(spaced.height).toBeCloseTo(plain.height + 10, 6);
    expect(spaced.lines.map((line) => line.y)).toEqual(plain.lines.map((line) => line.y + 4));
    // The glyphs are placed from the top of their line, which moves with it.
    expect(spaced.lines.map((line) => line.runs)).toEqual(plain.lines.map((line) => line.runs));
    expect(service.layout(content('', { spaceBefore: 4, spaceAfter: 6 }), 100).height).toBe(10);
  });

  test('spaces each run as its style says', () => {
    const mixed = content('ab');
    mixed.runs.push({ text: 'cd', style: { ...style, letterSpacing: 2 } });
    const width = service.measure(content('abcd')).max;
    expect(service.measure(mixed).max).toBeCloseTo(width + 2, 1);
  });
});

test('places every line as wide as it was measured, justified lines to the edge', () => {
  // Among them invisible characters, and a wide space that, unlike others, can end a line.
  const unit = fc.constantFrom(
    ...['a', 'V', 'f', 'i', ' ', ' ', '-', '\n', '\u00a0', '\u05d0', '1'],
    ...['\u200b', '\u200c', '\u200f', '\u00ad', '\u2003'],
  );
  const part = fc.record({
    text: fc.string({ unit, minLength: 1, maxLength: 8 }),
    size: fc.constantFrom(8, 10, 14),
    letterSpacing: fc.constantFrom(0, 0.5, 2, -1.5),
  });
  fc.assert(
    fc.property(
      fc.array(part, { minLength: 1, maxLength: 6 }),
      fc.constantFrom('ltr' as const, 'rtl' as const),
      fc.integer({ min: 20, max: 200 }),
      fc.boolean(),
      (parts, direction, width, justify) => {
        let end = 0;
        const spans = parts.map(({ text, ...settings }): ParagraphSpan => {
          end += text.length;
          return { end, fonts, ...settings };
        });
        const text = parts.map((one) => one.text).join('');
        const settings = { fonts, size: 10, direction, spans, justify };
        const paragraph = createParagraph(text, settings);
        const lines = paragraph.spans(width);
        const placed = lines.map((line) => paragraph.place(line, { x: 0, y: 0, color: black }));
        for (const [i, line] of lines.entries()) {
          const runs = placed[i] ?? [];
          // A line of invisible characters has nothing to show.
          if (glyphCount(runs) === 0) continue;
          const [left, right] = extent(runs);
          expect(left).toBeCloseTo(0, 2);
          expect(right).toBeCloseTo(line.width, 2);
        }
        const again = createParagraph(text, settings);
        expect(
          again.spans(width).map((line) => again.place(line, { x: 0, y: 0, color: black })),
        ).toEqual(placed);
      },
    ),
    { numRuns: 1000, seed: 21 },
  );
});
