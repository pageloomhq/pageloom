import { beforeAll, describe, expect, test } from 'bun:test';
import { toUnicodeCMap } from './embed';
import { parseFont } from './sfnt';
import { subsetFont } from './subset';

const root = `${import.meta.dir}/../../../..`;
let font: Uint8Array;
let wasm: Uint8Array;

beforeAll(async () => {
  font = await Bun.file(`${root}/assets/fonts/NotoSans-Regular.ttf`).bytes();
  wasm = await Bun.file(
    Bun.resolveSync('harfbuzzjs/dist/harfbuzz-subset.wasm', import.meta.dir),
  ).bytes();
});

describe('parseFont', () => {
  test('reads the metrics the PDF font objects need', () => {
    const info = parseFont(font);
    expect(info.postScriptName).toBe('NotoSans-Regular');
    expect(info.unitsPerEm).toBe(1000);
    expect(info.glyphCount).toBeGreaterThan(1000);
    expect(info.ascent).toBeGreaterThan(0);
    expect(info.descent).toBeLessThan(0);
    expect(info.capHeight).toBeGreaterThan(0);
    expect(info.advanceWidth(0)).toBeGreaterThan(0);
    expect(info.advanceWidth(info.glyphCount - 1)).toBeGreaterThanOrEqual(0);
  });

  test('rejects CFF fonts, collections and damaged files', () => {
    const tagged = (tag: string) => {
      const copy = font.slice();
      copy.set(new TextEncoder().encode(tag));
      return copy;
    };
    expect(() => parseFont(tagged('OTTO'))).toThrow('TrueType');
    expect(() => parseFont(tagged('ttcf'))).toThrow('TrueType');
    expect(() => parseFont(font.subarray(0, 100))).toThrow();
    expect(() => parseFont(new Uint8Array(0))).toThrow();
  });
});

describe('subsetFont', () => {
  test('keeps glyph IDs and the used outlines, and drops the others', async () => {
    const used = [36, 37, 68];
    const subset = await subsetFont(wasm, font, used);
    expect(subset.length).toBeLessThan(font.length / 10);
    const info = parseFont(subset);
    for (const gid of used) {
      expect(info.advanceWidth(gid)).toBe(parseFont(font).advanceWidth(gid));
      expect(info.glyphLength(gid)).toBeGreaterThan(0);
    }
    expect(info.glyphCount).toBe(69);
    expect(info.glyphLength(50)).toBe(0);
  });

  test('gives the same bytes every time', async () => {
    const first = await subsetFont(wasm, font, [36, 68]);
    expect(await subsetFont(wasm, font, [36, 68])).toEqual(first);
  });
});

describe('toUnicodeCMap', () => {
  test('maps ligatures and supplementary characters', () => {
    const cmap = toUnicodeCMap(
      new Map([
        [5, 'fi'],
        [0x1234, '😀'],
      ]),
    );
    expect(cmap).toContain('2 beginbfchar\n<0005> <00660069>\n<1234> <D83DDE00>\nendbfchar');
  });

  test('splits entries into blocks of at most 100', () => {
    const cmap = toUnicodeCMap(new Map(Array.from({ length: 250 }, (_, i) => [i + 1, 'a'])));
    expect(cmap.match(/\d+ beginbfchar/g)).toEqual([
      '100 beginbfchar',
      '100 beginbfchar',
      '50 beginbfchar',
    ]);
  });
});
