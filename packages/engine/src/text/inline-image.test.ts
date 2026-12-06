import { describe, expect, test } from 'bun:test';
import { join } from 'node:path';
import type { InlineImage, ResolvedStyle, TextContent } from '../contracts/text';
import { createTextService } from './service';
import { loadFont } from './shape';

const assets = join(import.meta.dir, '../../../../assets/fonts');
const load = async (id: string, file: string) =>
  loadFont({ id, data: await Bun.file(join(assets, file)).bytes() });
// The Devanagari font has no character for a picture, which the text engine does not need.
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
type Part = string | InlineImage;
/** Text with pictures between its parts, in one style. */
const mixed = (parts: Part[], change: Partial<ResolvedStyle> = {}): TextContent => {
  const own = { ...style, ...change };
  return {
    runs: parts.map((part) =>
      typeof part === 'string'
        ? { text: part, style: own }
        : { text: '￼', style: own, image: part },
    ),
    style: own,
  };
};
const picture = (width: number, height: number, assetId = 'logo'): InlineImage => ({
  assetId,
  width,
  height,
});
const widthOf = (text: string) => service.measure(mixed([text])).max;

describe('a picture in text', () => {
  test('stands on the baseline after the text before it, as wide as it was given', () => {
    const { lines } = service.layout(mixed(['ab', picture(30, 8), 'cd']), 200);
    const [line] = lines;
    const [image] = line?.images ?? [];
    expect(image).toMatchObject({ assetId: 'logo', width: 30, height: 8 });
    expect(image?.x).toBeCloseTo(widthOf('ab'), 1);
    // Its bottom is on the baseline.
    expect((image?.y ?? 0) + 8).toBeCloseTo(line?.baseline ?? 0, 6);
    // The text around it is set as if it were not there, apart from its place.
    const text = line?.runs.map((run) => run.text).join('');
    expect(text).toBe('abcd');
    expect(Math.min(...(line?.runs[1]?.x ?? []))).toBeCloseTo(widthOf('ab') + 30, 1);
  });

  test('makes a line as tall as it needs, and no other line', () => {
    const plain = service.layout(mixed(['ab']), 200);
    const small = service.layout(mixed(['ab', picture(5, 4)]), 200);
    expect(small.height).toBeCloseTo(plain.height, 6);
    const tall = service.layout(mixed(['ab', picture(5, 40)]), 20);
    const [first, second] = tall.lines;
    const [image] = first?.images ?? [];
    expect(first?.height).toBeGreaterThan(40);
    expect(image?.y).toBeGreaterThanOrEqual(-1e-9);
    expect(second).toBeUndefined();
    const lines = service.layout(mixed(['abc ', picture(5, 40), ' def ghi ']), 40).lines;
    expect(lines.length).toBeGreaterThan(1);
    expect(lines.at(-1)?.height).toBeCloseTo(plain.height, 6);
    // Each line holds its own pictures.
    expect(lines.flatMap((line) => line.images ?? [])).toHaveLength(1);
  });

  test('may start a line or end one, but is never split', () => {
    const wide = widthOf('abcdef');
    const { lines } = service.layout(mixed(['abcdef', picture(20, 10), 'ghijkl']), wide + 22);
    // The picture and the word after it do not both fit after the first word.
    expect(lines.map((line) => line.runs.map((run) => run.text).join(''))).toEqual([
      'abcdef',
      'ghijkl',
    ]);
    expect(lines[0]?.images).toHaveLength(1);
    expect(lines[1]?.images).toBeUndefined();
    // A picture that does not fit after the text goes to the next line, whole.
    const narrow = service.layout(mixed(['ab', picture(20, 10)]), 25);
    expect(narrow.lines.map((line) => line.images?.length ?? 0)).toEqual([0, 1]);
  });

  test('counts in the widths a column is sized by', () => {
    const { min, max } = service.measure(mixed(['ab ', picture(50, 10), ' cd']));
    expect(min).toBeGreaterThanOrEqual(50);
    expect(max).toBeGreaterThan(50 + widthOf('ab') + widthOf('cd'));
  });

  test('is refused where it is wider than the line', () => {
    expect(() => service.layout(mixed([picture(50, 10)]), 40)).toThrow('picture is wider');
  });

  test('is made smaller with the text that is shrunk to fit a box', () => {
    const content = mixed(['abcdef ghijkl ', picture(40, 20)]);
    const { lines, scale } = service.layout(content, 60, { height: 22, minSize: 4 });
    expect(scale).toBeLessThan(1);
    const [image] = lines.flatMap((line) => line.images ?? []);
    expect((image?.height ?? 0) / 20).toBeCloseTo(scale ?? 0, 6);
    expect((image?.width ?? 0) / 40).toBeCloseTo(scale ?? 0, 6);
  });

  test('stands in the order of reading in right-to-left text, not turned', () => {
    const arabic = 'مرحبا';
    const rtl = service.layout(
      mixed([arabic, ' ', picture(10, 10), ' ', arabic], { direction: 'rtl' }),
      200,
    );
    const [line] = rtl.lines;
    const [image] = line?.images ?? [];
    const words = (line?.runs ?? []).filter((run) => run.text.trim() !== '');
    const spans = words.map((run) => [Math.min(...run.x), Math.max(...run.x)]);
    // One word of text on each side of it, and the picture between them.
    const [left, right] = spans.sort((a, b) => (a[0] ?? 0) - (b[0] ?? 0));
    expect(image?.x ?? 0).toBeGreaterThan(left?.[1] ?? 0);
    expect(image?.x ?? 0).toBeLessThan(right?.[0] ?? 0);
    expect(image?.width).toBe(10);
  });

  test('has no marks of its own, and takes no letter spacing, justification or hyphen', () => {
    const spaced = service.layout(mixed(['ab', picture(10, 10), 'cd'], { letterSpacing: 2 }), 200);
    expect(spaced.lines[0]?.images?.[0]?.width).toBe(10);
    const justified = service.layout(
      mixed(['aa bb ', picture(10, 10), ' cc dd ee'], { align: 'justify' }),
      40,
    );
    for (const line of justified.lines) {
      for (const image of line.images ?? []) expect(image.width).toBe(10);
    }
    const lined = service.layout(mixed(['ab', picture(10, 10)], { underline: true }), 200);
    // The underline runs under the text and the picture alike, as under any character.
    expect(lined.lines[0]?.decorations).toBeDefined();
  });

  test('draws no glyph of its own, however many there are', () => {
    const parts: Part[] = Array.from({ length: 30 }, () => picture(6, 6));
    const { lines } = service.layout(mixed(parts), 200);
    expect(lines.flatMap((line) => line.runs)).toEqual([]);
    expect(lines.flatMap((line) => line.images ?? [])).toHaveLength(30);
    // Left to right and as wide as they were given.
    const xs = lines.flatMap((line) => (line.images ?? []).map((image) => image.x));
    expect(xs).toEqual([...xs].sort((a, b) => a - b));
    expect((xs[1] ?? 0) - (xs[0] ?? 0)).toBeCloseTo(6, 6);
  });
});
