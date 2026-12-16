import { describe, expect, test } from 'bun:test';
import { join } from 'node:path';
import type { GlyphRun } from '@pageloom/display-list';
import { colourShapes, outlineSegments, readColour } from './colour';
import { itemize } from './itemize';
import { loadFont } from './shape';

const fonts = join(import.meta.dir, '../../../../assets/fonts');
const emoji = loadFont({
  id: 'emoji',
  data: await Bun.file(join(fonts, 'TwemojiMozilla-Regular.ttf')).bytes(),
});
const sans = loadFont({
  id: 'sans',
  data: await Bun.file(join(fonts, 'NotoSans-Regular.ttf')).bytes(),
});
const grinning = emoji.font.nominalGlyph(0x1f600) as number;

describe('COLR version 0', () => {
  test('gives a colour glyph its layers, bottom first, in palette colours', () => {
    const layers = emoji.colour?.layers(grinning);
    expect(layers?.length).toBe(3);
    for (const layer of layers ?? []) {
      expect(layer.glyph).toBeGreaterThan(0);
      expect(layer.color?.alpha).toBe(1);
    }
    expect(emoji.colour?.layers(0)).toBeUndefined();
  });

  test('a font without COLR has none, and a cut table is ignored', () => {
    expect(sans.colour).toBeUndefined();
    expect(readColour(new Uint8Array(64))).toBeUndefined();
  });
});

test('HarfBuzz outlines become path segments, quadratic curves cubic', () => {
  const [move, line, curve, close] = outlineSegments('M0,0L10,0Q20,0 20,10Z');
  expect([move, line, close]).toEqual([['M', 0, 0], ['L', 10, 0], ['Z']]);
  const expected = [50 / 3, 0, 20, 10 / 3, 20, 10];
  expect(curve?.[0]).toBe('C');
  for (const [i, value] of expected.entries()) expect(curve?.[i + 1]).toBeCloseTo(value, 9);
  expect(outlineSegments('M-1.5,2e1C1,2,3,4,5,-6Z')).toEqual([
    ['M', -1.5, 20],
    ['C', 1, 2, 3, 4, 5, -6],
    ['Z'],
  ]);
});

test('the layers of a run are placed at its glyphs, scaled and turned the right way up', () => {
  const run: GlyphRun = {
    fontId: 'emoji',
    size: 36,
    color: { kind: 'solid', color: [1, 0, 0] },
    text: '😀',
    glyphs: Uint16Array.from([grinning]),
    x: Float32Array.from([100]),
    y: Float32Array.from([50]),
    clusters: Uint32Array.from([0]),
    direction: 'ltr',
    script: 'Zyyy',
  };
  const shapes = colourShapes(run, emoji.colour as never, emoji, emoji.unitsPerEm);
  expect(shapes).toHaveLength(3);
  const xs = shapes.flatMap(({ path }) =>
    path.segments.flatMap((s) => (s[0] === 'Z' ? [] : [s[1]])),
  );
  // Within the glyph's box: about one em wide from its origin.
  expect(Math.min(...xs)).toBeGreaterThanOrEqual(99);
  expect(Math.max(...xs)).toBeLessThanOrEqual(100 + 36 * 1.2);
  const ys = shapes.flatMap(({ path }) =>
    path.segments.flatMap((s) => (s[0] === 'Z' ? [] : [s[2]])),
  );
  expect(Math.max(...ys)).toBeLessThanOrEqual(50 + 36 * 0.3);
  expect(Math.min(...ys)).toBeLessThan(50);
  expect(shapes[0]?.fill.kind).toBe('solid');
});

test('emoji presentation and keycaps take the emoji font over the text font', () => {
  const chain = [
    { ...sans, serves: new Map([['Latn', 0]]) },
    { ...emoji, serves: new Map([['Zsye', 0]]) },
  ] as never;
  const fontsOf = (text: string) => itemize(text, chain).map((run) => run.fontId);
  expect(fontsOf('a 1\u{fe0f}\u{20e3}')).toEqual(['sans', 'emoji']);
  expect(fontsOf('a #')).toEqual(['sans']);
});
