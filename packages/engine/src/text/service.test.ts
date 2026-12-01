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

  test('measures line height from every font used, on any line', () => {
    const [latin, arabic] = [fonts[0], fonts.find((font) => /arabic/i.test(font.id))];
    if (!latin || !arabic) throw new Error('no fonts');
    const used = createParagraph('abc\nمرحبا', { fonts, size: 10 }).metrics(100);
    const height = (key: 'ascender' | 'descender') =>
      Math.max(...[latin, arabic].map((font) => (font[key] * 10) / font.unitsPerEm));
    expect(used.baseline).toBeCloseTo(height('ascender'), 6);
    expect(used.lineHeight).toBeCloseTo(height('ascender') + height('descender'), 6);
    const alone = createParagraph('abc', { fonts, size: 10 }).metrics(100);
    expect(used.lineHeight).toBeGreaterThan(alone.lineHeight);
  });

  test('starts a new line after a newline, with offsets into the text', () => {
    const text = 'ab  cd\n\nef\r\n';
    const { lines, height } = service.layout(content(text), 200);
    expect(lines.map((line) => text.slice(line.start, line.end))).toEqual(['ab  cd', '', 'ef', '']);
    expect(lines.map((line) => line.runs.map((run) => run.text).join(''))).toEqual([
      'ab cd',
      '',
      'ef',
      '',
    ]);
    expect(height).toBeCloseTo((lines[0]?.height ?? 0) * 4, 6);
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
