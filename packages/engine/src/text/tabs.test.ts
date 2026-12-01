// Left tab stops (adr/0022).
import { describe, expect, test } from 'bun:test';
import { join } from 'node:path';
import type { GlyphRun, Paint } from '@pageloom/display-list';
import fc from 'fast-check';
import type { ResolvedStyle, TextContent } from '../contracts/text';
import { resolveStyle } from '../resolve/style';
import { TextError } from './error';
import { createParagraph, type ParagraphSpan, type ParagraphStyle } from './paragraph';
import { createTextService } from './service';
import { loadFont } from './shape';

const assets = join(import.meta.dir, '../../../../assets/fonts');
const load = async (file: string) =>
  loadFont({ id: file, data: await Bun.file(join(assets, file)).bytes() });
const latin = await load('NotoSans-Regular.ttf');
const hebrew = await load('NotoSansHebrew-Regular.ttf');
const fonts = [latin, hebrew];
const black: Paint = { kind: 'solid', color: [0, 0, 0] };

type Settings = Omit<ParagraphStyle, 'fonts' | 'size'> & { letterSpacing?: number };

/** A 10 pt paragraph. */
function set(text: string, { letterSpacing = 0, ...settings }: Settings = {}) {
  const spans: ParagraphSpan[] = [{ end: text.length, fonts, size: 10, letterSpacing }];
  const paragraph = createParagraph(text, { fonts, size: 10, spans, ...settings });
  const place = (width = 1000) =>
    paragraph.spans(width).map((line) => paragraph.place(line, { x: 0, y: 0, color: black }));
  return { paragraph, place };
}
const stops = (...positions: number[]) => ({ tabs: { stops: positions, origin: 0 } });
const width = (text: string, settings: Settings = {}) => set(text, settings).paragraph.maxWidth;
/** Where each glyph of a line starts, from left to right. */
const places = (runs: GlyphRun[] = []) => runs.flatMap((run) => [...run.x]);

describe('tab stops', () => {
  test('starts the text after a tab at its stop', () => {
    const [line] = set('a\tb', stops(100)).place();
    expect(places(line)).toEqual([0, 100]);
    expect(width('a\tb', stops(100))).toBeCloseTo(100 + width('b'), 1);
  });

  test('draws nothing for the tab and keeps it in the line text', () => {
    const { paragraph, place } = set('a\tb');
    expect(paragraph.lines(1000)).toEqual(['a\tb']);
    expect(places(place()[0])).toHaveLength(2);
  });

  test('has stops every 36 points', () => {
    expect(places(set('a\tb\tc').place()[0])).toEqual([0, 36, 72]);
    expect(places(set('\t\tb').place()[0])).toEqual([72]);
  });

  test('goes on to the default stops after the last one given', () => {
    expect(places(set('a\tb\tc', stops(50)).place()[0])).toEqual([0, 50, 72]);
  });

  test('takes the next stop where the text has passed one', () => {
    const [line] = set('wwwwww\tb', stops(10, 90)).place();
    expect(places(line).at(-1)).toBe(90);
  });

  test('takes the stop after the one the text ends on', () => {
    const at = set('a').paragraph.spans(1000)[0]?.width as number;
    expect(places(set('a\tb', stops(at, 80)).place()[0]).at(-1)).toBe(80);
  });

  test('measures positions from the box, not from the indent', () => {
    const [line] = set('a\tb', { tabs: { stops: [100], origin: 20 } }).place();
    expect(places(line)).toEqual([0, 80]);
  });

  test('measures the first line from its own start', () => {
    const settings = { tabs: { stops: [100], origin: 20 }, firstIndent: 30 };
    const [first, second] = set('a\tb\nc\td', settings).place();
    expect(places(first)).toEqual([0, 50]);
    expect(places(second)).toEqual([0, 80]);
    expect(width('a\tb', settings)).toBeCloseTo(80 + width('b'), 1);
  });

  test('adds no letter spacing to the tab', () => {
    const [line] = set('ab\tcd', { ...stops(100), letterSpacing: 2 }).place();
    expect(places(line)[2]).toBe(100);
    expect(width('ab\tc', { ...stops(100), letterSpacing: 2 })).toBeCloseTo(100 + width('c'), 1);
  });

  test('keeps mixed directions on their own side of a tab', () => {
    const [line] = set('a אב\tג b', stops(100)).place();
    const after = (line ?? []).filter((run) => (run.x[0] as number) >= 100);
    expect(places(after)).toHaveLength(3);
  });

  test('rejects tabs in a right-to-left paragraph', () => {
    expect(() => set('א\tב', { direction: 'rtl' })).toThrow(TextError);
  });
});

describe('tabs and line breaks', () => {
  test('wraps text that does not fit after its stop', () => {
    const { paragraph } = set('a\twwwwwwww', stops(60));
    expect(paragraph.lines(80)).toEqual(['a\t', 'wwwwwwww']);
  });

  test('holds a stop beyond the line at its end', () => {
    const { paragraph } = set('a\tb', stops(500));
    expect(paragraph.lines(100)).toEqual(['a\t', 'b']);
    expect(paragraph.spans(100)[0]?.width).toBe(100);
  });

  test('wraps a tab that has no room left', () => {
    const { paragraph } = set('a\t\t\t', stops(500));
    expect(paragraph.lines(100)).toEqual(['a\t', '\t', '\t']);
    expect(paragraph.spans(100).every((line) => line.width <= 100)).toBe(true);
  });

  test('counts only the text for the narrowest width', () => {
    expect(set('a\twwww\tb', stops(300)).paragraph.minWidth).toBeCloseTo(width('wwww'), 1);
  });

  test('lays a very long run of tabs out line by line', () => {
    const started = performance.now();
    const lines = set('\t'.repeat(20_000)).paragraph.spans(360);
    expect(lines.length).toBeGreaterThan(1000);
    expect(performance.now() - started).toBeLessThan(5000);
  });

  test.each(['\u200b', '\u00ad', '\u200c', '\u200f', '\u2060'])(
    'lets nothing without width keep tabs at the end of a line: %j',
    (invisible) => {
      const { paragraph } = set(`a${`\t${invisible}`.repeat(50)}b`, stops(500));
      expect(paragraph.spans(100).length).toBeGreaterThan(40);
    },
  );

  test('puts one tab on each line where there is no room', () => {
    expect(set('\t\t\t').paragraph.lines(0)).toEqual(['\t', '\t', '\t']);
  });

  test('shapes each field of a long line once', () => {
    const started = performance.now();
    const lines = set('a\t'.repeat(2000)).paragraph.spans(14_000);
    expect(lines.length).toBeGreaterThan(1);
    expect(performance.now() - started).toBeLessThan(5000);
  });

  test('takes the height of a tab in larger type', () => {
    const spans: ParagraphSpan[] = [
      { end: 1, fonts, size: 10 },
      { end: 2, fonts, size: 30 },
    ];
    const paragraph = createParagraph('a\t', { fonts, size: 10, spans });
    expect(paragraph.height(1000)).toBeCloseTo(set('a').paragraph.height(1000) * 3, 5);
  });

  test('justifies only the spaces after the last tab', () => {
    const settings = { ...stops(100), justify: true };
    const text = 'a b\tc d wwwwwwwwwwwwwwwwwwww';
    const plain = set('a b\tc d', stops(100)).place()[0];
    const { paragraph, place } = set(text, settings);
    expect(paragraph.lines(150)[0]).toBe('a b\tc d');
    expect(paragraph.spans(150)[0]?.width).toBe(150);
    const [justified] = place(150);
    // All but the last letter stay where they were.
    expect(places(justified).slice(0, -1)).toEqual(places(plain).slice(0, -1));
    expect(places(justified).at(-1)).toBeGreaterThan(places(plain).at(-1) as number);
  });

  test('keeps all text, in order and within the width', () => {
    const piece = fc.constantFrom('a', 'word', ' ', '\t', '\n', 'אב', '.');
    fc.assert(
      fc.property(
        fc.array(piece, { maxLength: 40 }),
        fc.array(fc.integer({ min: 0, max: 300 }), { maxLength: 4 }),
        fc.integer({ min: 40, max: 250 }),
        (pieces, positions, at) => {
          const text = pieces.join('');
          const sorted = [...positions].sort((a, b) => a - b);
          const { paragraph, place } = set(text, stops(...sorted));
          const shown = paragraph.lines(at).join('');
          const bare = (value: string) => value.replace(/[ \n]/g, '');
          expect(bare(shown)).toBe(bare(text));
          for (const line of paragraph.spans(at)) {
            if (paragraph.minWidth <= at) expect(line.width).toBeLessThanOrEqual(at + 0.01);
          }
          for (const runs of place(at)) {
            const found = places(runs);
            expect(found).toEqual([...found].sort((a, b) => a - b));
          }
        },
      ),
      { seed: 22, numRuns: 200 },
    );
  });
});

describe('tabs through the text service', () => {
  const style: ResolvedStyle = {
    font: 'latin',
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
  const content = (paragraph: Partial<ResolvedStyle>): TextContent => ({
    runs: [{ text: 'a\tb', style }],
    style: { ...style, ...paragraph },
  });
  const xs = (paragraph: Partial<ResolvedStyle>) =>
    places(service.layout(content(paragraph), 200).lines[0]?.runs);

  test('places stops from the box, with indents', () => {
    const tabStops = [{ position: 100, kind: 'left' as const }];
    expect(xs({ tabStops, indent: { start: 20 } })).toEqual([20, 100]);
  });

  test('takes stops in any order', () => {
    const tabStops = [90, 50].map((position) => ({ position, kind: 'left' as const }));
    expect(xs({ tabStops })).toEqual([0, 50]);
  });

  test('moves a centred line as a whole', () => {
    const [a, b] = xs({ align: 'center' });
    expect((b as number) - (a as number)).toBe(36);
    expect(a).toBeGreaterThan(0);
  });
});

describe('tab stop styles', () => {
  const template = { formatVersion: 2 as const, sections: [], fonts: [] };
  const base = { tabStops: [{ position: 50, kind: 'left' as const }] } as ResolvedStyle;

  test('replaces the stops below, even with none', () => {
    expect(resolveStyle(template, { tabStops: [] }, base).tabStops).toEqual([]);
    expect(resolveStyle(template, {}, base).tabStops).toEqual(base.tabStops);
  });

  test('takes no more than 64 stops', () => {
    const many = (length: number) => ({
      tabStops: Array.from({ length }, (_, i) => ({ position: i + 1, kind: 'left' as const })),
    });
    expect(resolveStyle(template, many(64), base).tabStops).toHaveLength(64);
    expect(() => resolveStyle(template, many(65), base)).toThrow();
  });

  test.each([
    [{ position: 10, kind: 'right' as const }],
    [{ position: 10, kind: 'left' as const, leader: 'dot' as const }],
  ])('rejects what is not built yet: %o', (stop) => {
    expect(() => resolveStyle(template, { tabStops: [stop] }, base)).toThrow();
  });
});
