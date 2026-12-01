import { describe, expect, test } from 'bun:test';
import { join } from 'node:path';
import { loadFont } from '../text/shape';
import { type CanvasSurface, drawPage } from './draw';

const file = join(import.meta.dir, '../../../../assets/fonts/NotoSans-Regular.ttf');
const font = loadFont({ id: 'latin', data: await Bun.file(file).bytes() });
const glyph = font.font.nominalGlyph(65) as number;

function record() {
  const calls: string[] = [];
  const paths: string[] = [];
  const log =
    (name: string) =>
    (...values: unknown[]) =>
      void calls.push(`${name} ${values.join(' ')}`.trim());
  const surface: CanvasSurface<string> = {
    set fillStyle(value: unknown) {
      calls.push(`fillStyle ${value}`);
    },
    save: log('save'),
    restore: log('restore'),
    translate: log('translate'),
    scale: log('scale'),
    fillRect: log('fillRect'),
    fill: log('fill'),
  };
  const createPath = (data: string) => {
    paths.push(data);
    return `path${paths.length}`;
  };
  return { calls, paths, options: { fonts: [font], scale: 2, createPath }, surface };
}

describe('drawPage', () => {
  test('draws a white page, then rectangles and glyph outlines in order', () => {
    const { calls, paths, options, surface } = record();
    drawPage(
      surface,
      {
        width: 100,
        height: 50,
        items: [
          { type: 'rect', x: 1, y: 2, width: 3, height: 4, fill: [1, 0.5, 0] },
          {
            type: 'text',
            fontId: 'latin',
            size: 10,
            fill: [0, 0, 0],
            glyphs: [
              { id: glyph, x: 10, y: 20 },
              { id: glyph, x: 17, y: 20 },
            ],
          },
        ],
      },
      options,
    );
    const unit = 10 / font.unitsPerEm;
    expect(calls).toEqual([
      'save',
      'scale 2 2',
      'fillStyle rgb(255, 255, 255)',
      'fillRect 0 0 100 50',
      'fillStyle rgb(255, 128, 0)',
      'fillRect 1 2 3 4',
      'fillStyle rgb(0, 0, 0)',
      'save',
      'translate 10 20',
      `scale ${unit} ${-unit}`,
      'fill path1',
      'restore',
      'save',
      'translate 17 20',
      `scale ${unit} ${-unit}`,
      'fill path1',
      'restore',
      'restore',
    ]);
    // One outline for the repeated glyph, as SVG path data.
    expect(paths).toHaveLength(1);
    expect(paths[0]).toStartWith('M');
  });

  test('rejects what the PDF writer rejects, and restores the canvas', () => {
    const rect = { type: 'rect' as const, x: 0, y: 0, width: 1, height: 1 };
    const text = { type: 'text' as const, fontId: 'latin', size: 10, glyphs: [] };
    const black: [number, number, number] = [0, 0, 0];
    const at = (id: number, x = 0) => ({ ...text, fill: black, glyphs: [{ id, x, y: 0 }] });
    const bad = [
      { width: 0, height: 1, items: [] },
      { width: 1, height: 20_000, items: [] },
      { width: 1, height: 1, items: [{ ...rect, fill: [2, 0, 0] as [number, number, number] }] },
      { width: 1, height: 1, items: [{ ...rect, fill: black, x: Number.NaN }] },
      { width: 1, height: 1, items: [{ ...text, size: 0, fill: black }] },
      { width: 1, height: 1, items: [at(999_999)] },
      { width: 1, height: 1, items: [at(font.glyphCount)] },
      { width: 1, height: 1, items: [at(glyph, Number.POSITIVE_INFINITY)] },
    ];
    for (const page of bad) {
      const { calls, options, surface } = record();
      expect(() => drawPage(surface, page, options)).toThrow();
      const count = (name: string) => calls.filter((call) => call === name).length;
      expect(count('restore')).toBe(count('save'));
    }
  });

  test('rejects an unknown font', () => {
    const { options, surface } = record();
    const items = [
      { type: 'text' as const, fontId: 'none', size: 10, fill: [0, 0, 0] as [0, 0, 0], glyphs: [] },
    ];
    expect(() => drawPage(surface, { width: 1, height: 1, items }, options)).toThrow(
      'unknown font',
    );
  });
});
