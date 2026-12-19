import { describe, expect, test } from 'bun:test';
import type { Block, TemplateDocument } from '@pageloom/core';
import {
  alignChanges,
  changeFrames,
  distributeChanges,
  type Rect,
  resizeRect,
  snapMove,
} from './design';
import { buildTree } from './tree';

const page = { w: 600, h: 800 };
const content: Rect = { x: 50, y: 50, w: 500, h: 700 };

describe('snapping', () => {
  test('an edge near a margin or another item snaps to it, with a guide', () => {
    const snap = snapMove({ x: 53, y: 200, w: 100, h: 40 }, [], page, content, 5);
    expect(snap.dx).toBe(-3);
    expect(snap.guides).toContainEqual(expect.objectContaining({ axis: 'x', at: 50 }));
    const toItem = snapMove(
      { x: 300, y: 402, w: 50, h: 50 },
      [{ x: 100, y: 400, w: 80, h: 20 }],
      page,
      content,
      5,
    );
    expect(toItem.dy).toBe(-2);
  });
  test('centres snap to the page centre; nothing near means no move', () => {
    expect(snapMove({ x: 248, y: 100, w: 100, h: 10 }, [], page, content, 5).dx).toBe(2);
    const none = snapMove({ x: 120, y: 120, w: 10, h: 10 }, [], page, content, 5);
    expect([none.dx, none.dy, none.guides.length]).toEqual([0, 0, 0]);
  });
});

describe('resizing', () => {
  const start = { x: 100, y: 100, w: 200, h: 100 };
  test('the opposite edges stay; never below the smallest size', () => {
    expect(resizeRect(start, 'w', 50, 0, false)).toEqual({ x: 150, y: 100, w: 150, h: 100 });
    expect(resizeRect(start, 'n', 0, 500, false)).toEqual({ x: 100, y: 196, w: 200, h: 4 });
  });
  test('Shift on a corner keeps the proportions', () => {
    expect(resizeRect(start, 'se', 100, 0, true)).toEqual({ x: 100, y: 100, w: 300, h: 150 });
  });
});

describe('align and distribute', () => {
  const rects = new Map<string, Rect>([
    ['a', { x: 10, y: 10, w: 20, h: 20 }],
    ['b', { x: 100, y: 40, w: 40, h: 20 }],
    ['c', { x: 50, y: 80, w: 10, h: 20 }],
  ]);
  test('several items align to their bounds; one to the content area', () => {
    const right = alignChanges(rects, 'right', content);
    expect(right.get('a')).toEqual({ dx: 110, dy: 0 });
    expect(right.has('b')).toBe(false);
    const one = alignChanges(new Map([['a', { x: 10, y: 10, w: 20, h: 20 }]]), 'center', content);
    expect(one.get('a')).toEqual({ dx: 280, dy: 0 });
  });
  test('three or more get equal gaps; the outermost stay', () => {
    // Across: a (10-30), c (50-60), b (100-140): span 130, sizes 70, gaps 30.
    const across = distributeChanges(rects, 'x');
    expect(across.get('c')).toEqual({ dx: 10, dy: 0 });
    expect(across.has('a') || across.has('b')).toBe(false);
    expect(distributeChanges(new Map([...rects].slice(0, 2)), 'x').size).toBe(0);
  });
});

test('frame changes apply to the canvas items as one template', () => {
  const qr = (id: string) => ({ id, t: 'qr', value: 'x' }) as unknown as Block;
  const template: TemplateDocument = {
    formatVersion: 2,
    fonts: [{ id: 'body', family: 'Noto Sans', source: 'builtin' }],
    sections: [
      {
        id: 's',
        page: { size: 'A4', margins: { top: 36, right: 36, bottom: 36, left: 36 } },
        body: [
          {
            id: 'c',
            t: 'canvas',
            height: 'page',
            children: [
              { frame: { x: 0, y: 0, w: 50, h: 50 }, block: qr('q1'), pushDown: true },
              { frame: { x: 100, y: 0, w: 50, h: 50 }, block: qr('q2') },
            ],
          } as Block,
        ],
      },
    ],
  };
  const next = changeFrames(
    template,
    buildTree(template),
    new Map([
      ['q1', { dx: 10.004, dy: 5 }],
      ['q2', { dx: 0, dy: 0, dw: 20, dh: -100 }],
    ]),
  );
  const canvas = next.sections[0]?.body[0] as
    | { children: { frame: unknown; pushDown?: boolean }[] }
    | undefined;
  const items = canvas?.children ?? [];
  expect(items[0]).toMatchObject({ frame: { x: 10, y: 5, w: 50, h: 50 }, pushDown: true });
  expect(items[1]?.frame).toEqual({ x: 100, y: 0, w: 70, h: 4 });
});
