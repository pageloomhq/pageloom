// Bleed and crop marks (adr/0129): the page keeps its layout; paint at its edges runs on past them.
import { describe, expect, test } from 'bun:test';
import { type Block, build } from '@pageloom/core';
import type { DisplayList } from '@pageloom/display-list';
import { layoutDocument } from '@pageloom/engine';
import { builtinPlugins } from './registry';
import { resources } from './testing';

const band = (id: string, color: string) =>
  ({ id, t: 'shape', kind: 'rect', fill: { kind: 'solid', color } }) as never as Block;
const item = (block: Block, x: number, y: number, w: number, h: number) => ({
  frame: { x, y, w, h },
  block,
});

const print = (page: object, underlay = [item(band('top', '#336699'), 0, 0, 200, 40)]) =>
  layoutDocument(
    build.template(
      [
        build.section([build.paragraph('Text', { id: 'p' })], {
          page: {
            size: { width: 200, height: 300 },
            margins: { top: 50, right: 20, bottom: 20, left: 20 },
            ...page,
          },
          underlay: [...underlay, item(band('inside', '#993366'), 30, 100, 50, 50)],
        } as never),
      ],
      { fonts: [{ id: 'body', family: 'Noto Sans', source: 'builtin' }] },
    ),
    {},
    { plugins: builtinPlugins, resources },
  );

/** The corners of each filled path, as [left, top, right, bottom]. */
const fills = (list: DisplayList | undefined) =>
  (list?.commands ?? []).flatMap((c) => {
    if (c.op !== 'path' || !c.fill) return [];
    const points = c.path.segments.flatMap((s) => (s[0] === 'Z' ? [] : [[s[1], s[2]] as const]));
    const xs = points.map(([x]) => x);
    const ys = points.map(([, y]) => y);
    return [[Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)]];
  });

describe('bleed', () => {
  test('a band at the top edge runs into the bleed on the sides it touches; the rest stays', async () => {
    const plain = await print({});
    const bled = await print({ bleed: 9, cropMarks: true });
    expect(bled.displayLists[0]?.print).toEqual({ bleed: 9, marks: 'crop' });
    expect(plain.displayLists[0]?.print).toBeUndefined();
    expect(fills(plain.displayLists[0])).toEqual([
      [0, 0, 200, 40],
      [30, 100, 80, 150],
    ]);
    expect(fills(bled.displayLists[0])).toEqual([
      [-9, -9, 209, 40],
      [30, 100, 80, 150],
    ]);
    // Text and layout do not move.
    expect(bled.pages[0]?.content.map((f) => [f.box.x, f.box.y])).toEqual(
      plain.pages[0]?.content.map((f) => [f.box.x, f.box.y]),
    );
  });

  test('crop marks alone add no bleed', async () => {
    const result = await print({ cropMarks: true });
    expect(result.displayLists[0]?.print).toEqual({ bleed: 0, marks: 'crop' });
    expect(fills(result.displayLists[0])[0]).toEqual([0, 0, 200, 40]);
  });

  test('more than an inch, or bleed on a roll, is refused', async () => {
    await expect(print({ bleed: 80 })).rejects.toThrow('72 pt');
    await expect(print({ size: 'Receipt80', bleed: 9 })).rejects.toThrow('A roll has no bleed');
  });
});
