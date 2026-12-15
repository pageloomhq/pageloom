import { describe, expect, test } from 'bun:test';
import { join } from 'node:path';
import type { DisplayCommand, DisplayList, GlyphRun, Paint } from '@pageloom/display-list';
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
  const set = (name: string) => (value: unknown) => void calls.push(`${name} ${value}`);
  const surface = {
    save: log('save'),
    restore: log('restore'),
    translate: log('translate'),
    scale: log('scale'),
    fillRect: log('fillRect'),
    fill: log('fill'),
    stroke: log('stroke'),
    setLineDash: set('dash'),
    createLinearGradient: (...values: number[]) => {
      calls.push(`linear ${values.join(' ')}`);
      return { addColorStop: log('stop'), toString: () => 'gradient' };
    },
    createRadialGradient: (...values: number[]) => {
      calls.push(`radial ${values.join(' ')}`);
      return { addColorStop: log('stop'), toString: () => 'gradient' };
    },
  } as unknown as CanvasSurface<string>;
  for (const name of [
    'fillStyle',
    'strokeStyle',
    'lineWidth',
    'lineCap',
    'lineJoin',
    'miterLimit',
    'lineDashOffset',
  ]) {
    Object.defineProperty(surface, name, { set: set(name) });
  }
  const createPath = (data: string) => {
    paths.push(data);
    return `path${paths.length}`;
  };
  return { calls, paths, options: { fonts: [font], scale: 2, createPath }, surface };
}

const solid = (r: number, g: number, b: number): Paint => ({ kind: 'solid', color: [r, g, b] });
const run = (ids: number[], xs: number[], change: Partial<GlyphRun> = {}): DisplayCommand => ({
  op: 'text',
  run: {
    fontId: 'latin',
    size: 10,
    color: solid(0, 0, 0),
    text: 'A'.repeat(ids.length),
    glyphs: Uint16Array.from(ids),
    x: Float32Array.from(xs),
    y: new Float32Array(ids.length).fill(20),
    clusters: Uint32Array.from(ids, (_, i) => i),
    direction: 'ltr',
    script: 'Latn',
    ...change,
  },
});
const page = (...commands: DisplayCommand[]): DisplayList => ({
  pageSize: { width: 100, height: 50 },
  commands,
  resources: { fonts: [], images: [] },
});
const box: DisplayCommand = {
  op: 'path',
  path: { segments: [['M', 1, 2], ['L', 4, 2], ['C', 4, 3, 4, 4, 4, 6], ['Z']] },
  fill: solid(1, 0.5, 0),
};

describe('drawPage', () => {
  test('draws a white page, then paths and glyph outlines in order', () => {
    const { calls, paths, options, surface } = record();
    drawPage(surface, page(box, run([glyph, glyph], [10, 17])), options);
    const unit = 10 / font.unitsPerEm;
    expect(calls).toEqual([
      'save',
      'scale 2 2',
      'fillStyle rgb(255, 255, 255)',
      'fillRect 0 0 100 50',
      'fillStyle rgb(255, 128, 0)',
      'fill path1 nonzero',
      'fillStyle rgb(0, 0, 0)',
      'save',
      'translate 10 20',
      `scale ${unit} ${-unit}`,
      'fill path2',
      'restore',
      'save',
      'translate 17 20',
      `scale ${unit} ${-unit}`,
      'fill path2',
      'restore',
      'restore',
    ]);
    expect(paths[0]).toBe('M 1 2 L 4 2 C 4 3 4 4 4 6 Z');
    // One outline for the repeated glyph, as SVG path data.
    expect(paths).toHaveLength(2);
    expect(paths[1]).toStartWith('M');
  });

  test('strokes paths and follows saves', () => {
    const { calls, options, surface } = record();
    const line: DisplayCommand = {
      op: 'path',
      path: {
        segments: [
          ['M', 0, 0],
          ['L', 9, 9],
        ],
      },
      stroke: { paint: solid(0, 0, 1), width: 2, dash: [3, 1], cap: 'round' },
    };
    drawPage(surface, page({ op: 'save' }, line, { op: 'restore' }), options);
    expect(calls.slice(4)).toEqual([
      'save',
      'strokeStyle rgb(0, 0, 255)',
      'lineWidth 2',
      'lineCap round',
      'lineJoin miter',
      'miterLimit 10',
      'dash 3,1',
      'lineDashOffset 0',
      'stroke path1',
      'restore',
      'restore',
    ]);
  });

  test('fills by the rule of the path', () => {
    const { calls, options, surface } = record();
    const path = { ...(box as Extract<DisplayCommand, { op: 'path' }>).path, rule: 'evenodd' };
    drawPage(surface, page({ ...box, path } as DisplayCommand), options);
    expect(calls).toContain('fill path1 evenodd');
  });

  test('fills with gradients in page space, as the PDF writer does', () => {
    const { calls, options, surface } = record();
    const stops = [
      { at: 0, color: [1, 0, 0] as [number, number, number] },
      { at: 1, color: [0, 0, 1] as [number, number, number] },
    ];
    const linear = { kind: 'linear', from: { x: 1, y: 2 }, to: { x: 3, y: 4 }, stops };
    const radial = { kind: 'radial', center: { x: 5, y: 6 }, radius: 7, stops };
    drawPage(
      surface,
      page({ ...box, fill: linear } as DisplayCommand, { ...box, fill: radial } as DisplayCommand),
      options,
    );
    // After the white sheet.
    expect(calls.filter((c) => /^(linear|radial|stop|fillStyle)/.test(c)).slice(1)).toEqual([
      'linear 1 2 3 4',
      'stop 0 rgb(255, 0, 0)',
      'stop 1 rgb(0, 0, 255)',
      'fillStyle gradient',
      'radial 5 6 0 5 6 7',
      'stop 0 rgb(255, 0, 0)',
      'stop 1 rgb(0, 0, 255)',
      'fillStyle gradient',
    ]);
  });

  test('rejects an unknown font', () => {
    const { options, surface } = record();
    const list = page(run([glyph], [0], { fontId: 'none' }));
    expect(() => drawPage(surface, list, options)).toThrow('unknown font');
  });

  test('clips, sets opacity and draws the images it was given', () => {
    const { calls, options, surface } = record();
    Object.assign(surface, {
      clip: (path: string, rule: string) => void calls.push(`clip ${path} ${rule}`),
      drawImage: (...values: unknown[]) => void calls.push(`image ${values.join(' ')}`),
    });
    Object.defineProperty(surface, 'globalAlpha', {
      set: (value: number) => void calls.push(`alpha ${value}`),
    });
    const image: DisplayCommand = {
      op: 'image',
      assetId: 'a',
      x: 1,
      y: 2,
      width: 3,
      height: 4,
    };
    const clip: DisplayCommand = { op: 'clip', path: box.path };
    const list = page(clip, { op: 'opacity', value: 0.5 }, image);
    drawPage(surface, list, { ...options, images: new Map([['a', 'bitmap']]) });
    expect(calls.filter((call) => /^(clip|alpha|image)/.test(call))).toEqual([
      'clip path1 nonzero',
      'alpha 0.5',
      'image bitmap 1 2 3 4',
    ]);
    expect(() => drawPage(surface, page(image), options)).toThrow('unknown image');
    const flat: DisplayCommand = { ...image, width: 0 };
    const known = { ...options, images: new Map([['a', 'bitmap']]) };
    expect(() => drawPage(surface, page(flat), known)).toThrow('needs a size');
  });

  test('smooths a picture shown smaller either way, and not an enlarged one', () => {
    const { calls, options, surface } = record();
    Object.assign(surface, { drawImage: () => {} });
    Object.defineProperty(surface, 'imageSmoothingEnabled', {
      set: (value: boolean) => void calls.push(`smooth ${value}`),
    });
    const sizes = [
      { width: 10, height: 10 },
      { width: 100, height: 10 },
      { width: 10, height: 100 },
    ];
    // The page is drawn at 2 pixels a point, and each picture takes 20 by 20 of them.
    for (const size of sizes) {
      const image: DisplayCommand = {
        op: 'image',
        assetId: 'a',
        x: 0,
        y: 0,
        width: 10,
        height: 10,
      };
      drawPage(surface, page(image), { ...options, images: new Map([['a', size]]) });
    }
    expect(calls.filter((call) => call.startsWith('smooth'))).toEqual([
      'smooth false',
      'smooth true',
      'smooth true',
    ]);
  });

  test('rejects what the PDF writer rejects, and restores the canvas', () => {
    const bad: DisplayList[] = [
      { ...page(), pageSize: { width: 0, height: 1 } },
      { ...page(), pageSize: { width: 1, height: 20_000 } },
      page({ ...box, fill: solid(2, 0, 0) }),
      page({ op: 'restore' }),
      page({ op: 'save' }),
      page({ op: 'opacity', value: 2 }),
      page({ op: 'transform', m: [1, 0, 0, 1, 0, 0] }),
      page(run([glyph], [0], { size: 0 })),
      page(run([999_999], [0])),
      page(run([font.glyphCount], [0])),
      page({ op: 'save' }, run([font.glyphCount], [0]), { op: 'restore' }),
      page(run([glyph], [Number.POSITIVE_INFINITY])),
    ];
    for (const list of bad) {
      const { calls, options, surface } = record();
      expect(() => drawPage(surface, list, options)).toThrow();
      const count = (name: string) => calls.filter((call) => call === name).length;
      expect(count('restore')).toBe(count('save'));
    }
  });
});
