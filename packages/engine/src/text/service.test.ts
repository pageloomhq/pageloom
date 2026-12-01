import { describe, expect, test } from 'bun:test';
import { join } from 'node:path';
import type { ResolvedStyle, TextContent } from '../contracts/text';
import { firstStrong } from './bidi';
import { createParagraph } from './paragraph';
import { createTextService } from './service';
import { loadFont } from './shape';

const assets = join(import.meta.dir, '../../../../assets/fonts');
const load = async (id: string, file: string) =>
  loadFont({ id, data: await Bun.file(join(assets, file)).bytes() });
const fonts = [
  await load('latin', 'NotoSans-Regular.ttf'),
  await load('arabic', 'NotoSansArabic-Regular.ttf'),
];
const service = createTextService(() => fonts);

const style: ResolvedStyle = {
  font: 'f',
  weight: 400,
  italic: false,
  size: 10,
  color: { kind: 'solid', color: [0, 0, 0] },
  lineHeight: 1,
  letterSpacing: 0,
  align: 'start',
  direction: 'ltr',
};
const content = (text: string, change: Partial<ResolvedStyle> = {}): TextContent => {
  const own = { ...style, ...change };
  return { runs: [{ text, style: own }], style: own };
};
const left = (text: string, change: Partial<ResolvedStyle> = {}) => {
  const [line] = service.layout(content(text, change), 200).lines;
  return Math.min(...(line?.runs.flatMap((run) => [...run.x]) ?? []));
};

describe('createTextService', () => {
  test('wraps lines and says which characters each holds', () => {
    const text = '  alpha  beta gamma';
    const { lines, height } = service.layout(content(text), 40);
    expect(lines.map((line) => text.slice(line.start, line.end))).toEqual([
      'alpha',
      'beta',
      'gamma',
    ]);
    expect(lines.map((line) => line.y)).toEqual([0, 1, 2].map((i) => (i * height) / 3));
  });

  test('joins runs of one style and shares extra line height above and below', () => {
    const joined = content('ab');
    joined.runs.push({ text: 'cd', style });
    const single = service.layout(joined, 200);
    const double = service.layout(content('abcd', { lineHeight: 2 }), 200);
    expect(single.lines[0]?.runs[0]?.text).toBe('abcd');
    expect(double.height).toBeCloseTo(single.height * 2, 6);
    expect(double.lines[0]?.baseline).toBeCloseTo(
      (single.lines[0]?.baseline ?? 0) + single.height / 2,
      6,
    );
  });

  test('aligns by the direction of the text', () => {
    const width = service.measure(content('abc')).max;
    expect(left('abc')).toBe(0);
    expect(left('abc', { align: 'end' })).toBeCloseTo(200 - width, 1);
    expect(left('abc', { align: 'center' })).toBeCloseTo((200 - width) / 2, 1);
    expect(left('abc', { direction: 'rtl', align: 'end' })).toBe(0);
    // `auto` takes the first letter's direction, so Arabic starts at the right.
    expect(left('12 مرحبا', { direction: 'auto' })).toBeGreaterThan(100);
    expect(left('abc مرحبا', { direction: 'auto' })).toBe(0);
  });

  test('takes the line height from the first font and those the text uses', () => {
    const height = (text: string) => service.layout(content(text), 200).height;
    const [latin, arabic] = fonts;
    const of = (...used: typeof fonts) => {
      const part = (value: 'ascender' | 'descender') =>
        Math.max(...used.map((font) => (font[value] * 10) / font.unitsPerEm));
      return part('ascender') + part('descender');
    };
    if (!latin || !arabic) throw new Error('no fonts');
    expect(of(latin, arabic)).toBeGreaterThan(of(latin));
    expect(height('abc')).toBeCloseTo(of(latin), 6);
    expect(height('abc مرحبا')).toBeCloseTo(of(latin, arabic), 6);
    // The first font counts even where the text does not use it: here the taller one.
    const tallFirst = createTextService(() => [arabic, latin]);
    expect(tallFirst.layout(content('abc'), 200).height).toBeCloseTo(of(arabic, latin), 6);
  });

  test('counts every font a wrapped line is set in', () => {
    // The full stop stays in the font before it within a line, but not at the start of one.
    const font = (id: string, base: (typeof fonts)[number], has: string, serves?: string) => ({
      ...base,
      id,
      covers: (code: number) => has.includes(String.fromCodePoint(code)),
      ...(serves && { serves: new Map([[serves, 0]]) }),
    });
    const [latin, arabic] = fonts;
    if (!latin || !arabic) throw new Error('no fonts');
    const chain = [
      font('first', latin, ' a'),
      font('other', latin, ' W.', 'Grek'),
      font('tall', arabic, '.', 'Latn'),
    ];
    const paragraph = createParagraph('W . a', { fonts: chain, size: 10 });
    const height = (value: typeof latin) =>
      ((value.ascender + value.descender) * 10) / value.unitsPerEm;
    // Wide enough for ". a" and not for "W .".
    const width = createParagraph('. a', { fonts: chain, size: 10 }).maxWidth;
    expect(paragraph.lines(width)).toEqual(['W', '. a']);
    expect(paragraph.metrics(width).lineHeight).toBeCloseTo(height(arabic), 6);
    expect(paragraph.metrics(1000).lineHeight).toBeCloseTo(height(latin), 6);
  });

  test('rejects a word wider than the space', () => {
    expect(() => service.layout(content('a incomprehensibility'), 30)).toThrow('wider than');
  });

  test('marks runs with the language', () => {
    const { lines } = service.layout(content('abc', { lang: 'en-GB' }), 200);
    expect(lines[0]?.runs[0]?.lang).toBe('en-GB');
  });

  test('gives empty text no lines', () => {
    expect(service.layout(content(''), 100)).toEqual({ lines: [], height: 0 });
  });

  test('reports mixed styles and links', () => {
    const mixed = content('a');
    mixed.runs.push({ text: 'b', style: { ...style, size: 12 } });
    expect(() => service.measure(mixed)).toThrow('Different styles');
    const linked = content('a');
    linked.runs = [{ text: 'a', style, link: { url: 'https://example.com' } }];
    expect(() => service.measure(linked)).toThrow('Links');
  });
});

test('skips isolated text when taking the direction from the first letter', () => {
  expect(firstStrong('⁧مرحبا⁩ abc')).toBe('ltr');
  expect(firstStrong('12 שלום abc')).toBe('rtl');
  expect(firstStrong('123 !')).toBe('ltr');
});
