import { describe, expect, test } from 'bun:test';
import { contrast, fixedColour, hex } from './colour';
import { designCheck } from './design-check';
import { apply, backgroundAt, compose, inside, invert, samplePaint, sceneOf } from './scene';
import { designDefaults, resolveDesignSettings } from './settings';

describe('colour', () => {
  test('contrast as WCAG measures it', () => {
    expect(contrast([0, 0, 0], [1, 1, 1])).toBeCloseTo(21, 5);
    expect(contrast([1, 1, 1], [1, 1, 1])).toBe(1);
    const grey = 0x76 / 255;
    expect(contrast([grey, grey, grey], [1, 1, 1])).toBeCloseTo(4.54, 2);
  });

  test('the nearest colour with enough contrast, darker or lighter', () => {
    const grey: [number, number, number] = [0.6, 0.6, 0.6];
    const darker = fixedColour(grey, [1, 1, 1], 4.5) as [number, number, number];
    expect(contrast(darker, [1, 1, 1])).toBeGreaterThanOrEqual(4.5);
    expect(contrast(darker, [1, 1, 1])).toBeLessThan(4.7);
    const lighter = fixedColour(grey, [0.1, 0.1, 0.1], 7) as [number, number, number];
    expect(lighter[0]).toBeGreaterThan(0.6);
    expect(contrast(lighter, [0.1, 0.1, 0.1])).toBeGreaterThanOrEqual(7);
    expect(fixedColour(grey, [0.5, 0.5, 0.5], 21)).toBeUndefined();
    expect(hex([1, 0.5, 0])).toBe('#FF8000');
  });
});

describe('scene', () => {
  test('transforms compose in the order the display list gives them', () => {
    const moved = compose([2, 0, 0, 2, 0, 0], [1, 0, 0, 1, 10, 20]);
    expect(apply(moved, 1, 1)).toEqual([12, 22]);
    expect(apply(invert(moved), 12, 22)).toEqual([1, 1]);
  });

  test('a point inside a path, by either fill rule', () => {
    const square = (x: number, size: number) =>
      [
        ['M', x, x],
        ['L', x + size, x],
        ['L', x + size, x + size],
        ['L', x, x + size],
        ['Z'],
      ] as never[];
    const ring = { segments: [...square(0, 10), ...square(3, 4)] };
    expect(inside(ring, 1, 1)).toBe(true);
    expect(inside(ring, 5, 5)).toBe(true);
    expect(inside({ ...ring, rule: 'evenodd' }, 5, 5)).toBe(false);
    expect(inside(ring, 11, 5)).toBe(false);
  });

  test('gradients are sampled where the point falls', () => {
    const paint = {
      kind: 'linear' as const,
      from: { x: 0, y: 0 },
      to: { x: 100, y: 0 },
      stops: [
        { at: 0, color: [0, 0, 0] as [number, number, number] },
        { at: 1, color: [1, 1, 1] as [number, number, number] },
      ],
    };
    expect(samplePaint(paint, 50, 7)).toEqual([0.5, 0.5, 0.5, 1]);
    expect(samplePaint(paint, -5, 0)).toEqual([0, 0, 0, 1]);
  });

  test('the background is what was painted before, blended over white', () => {
    const rect = {
      segments: [['M', 0, 0], ['L', 10, 0], ['L', 10, 10], ['L', 0, 10], ['Z']] as never[],
    };
    const scene = sceneOf({
      pageSize: { width: 20, height: 20 },
      commands: [
        { op: 'path', path: rect, fill: { kind: 'solid', color: [0, 0, 0] } },
        { op: 'save' },
        { op: 'opacity', value: 0.5 },
        { op: 'path', path: rect, fill: { kind: 'solid', color: [1, 0, 0] } },
        { op: 'restore' },
        { op: 'save' },
      ],
      resources: { fonts: [], images: [] },
    });
    expect(backgroundAt(scene, 5, 5, 5, undefined, 1)).toEqual([0.5, 0, 0]);
    expect(backgroundAt(scene, 1, 5, 5, undefined, 1)).toEqual([0, 0, 0]);
    expect(backgroundAt(scene, 5, 15, 15, undefined, 1)).toEqual([1, 1, 1]);
  });
});

describe('settings', () => {
  test('the medium sets the defaults, and a document with a bleed is for print', () => {
    expect(designDefaults('screen').textSize.min).toBe(9);
    expect(resolveDesignSettings({}, true).imageDpi).toEqual({ warn: 300, strong: 200 });
    expect(resolveDesignSettings({}, false).medium).toBe('document');
    const tuned = resolveDesignSettings({ off: ['fonts'], fonts: { families: 2 } }, false);
    expect(tuned.on.has('fonts')).toBe(false);
    expect(tuned.fonts).toEqual({ families: 2, styles: 6 });
  });
});

test('text shrunk below 70% of its size', () => {
  const run = (scale: number) =>
    designCheck({
      pages: [],
      displayLists: [],
      owners: [],
      font: () => undefined,
      fontFiles: [],
      images: [],
      block: () => undefined,
      faces: [],
      emptyFields: new Map(),
      adjustments: [{ kind: 'text-shrunk', blockId: 'p', scale }],
      options: {},
    });
  expect(run(0.7)).toEqual([]);
  expect(run(0.69)).toMatchObject([
    { rule: 'shrunk', blockId: 'p', measured: 0.69, threshold: 0.7, severity: 'warning' },
  ]);
});
