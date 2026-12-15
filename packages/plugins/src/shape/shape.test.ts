import { describe, expect, test } from 'bun:test';
import { type Block, build } from '@pageloom/core';
import type { DisplayCommand } from '@pageloom/display-list';
import { render } from '../testing';

const black = { kind: 'solid', color: '#000000' };
const red = { kind: 'solid', color: '#ff0000' };
const stroke = { width: 2, paint: black };
const shape = (kind: string, extra: object = { stroke }, id = 's') =>
  ({ id, t: 'shape', kind, ...extra }) as never as Block;
const item = (block: Block, x = 5, y = 7, w = 40, h = 20) => ({ frame: { x, y, w, h }, block });
const canvas = (children: object[], height = 100) =>
  ({ id: 'c', t: 'canvas', height, children }) as never as Block;
const paths = async (body: Block[]) => {
  const { displayLists } = await render(body);
  return (displayLists[0]?.commands ?? []).filter(
    (c): c is Extract<DisplayCommand, { op: 'path' }> => c.op === 'path',
  );
};

describe('shape', () => {
  // The page has margins of 10.
  test('draws a rectangle that fills its frame', async () => {
    const [path] = await paths([canvas([item(shape('rect', { stroke, fill: red }))])]);
    expect(path?.path.segments).toEqual([
      ['M', 15, 17],
      ['L', 55, 17],
      ['L', 55, 37],
      ['L', 15, 37],
      ['Z'],
    ]);
    expect(path?.fill).toEqual({ kind: 'solid', color: [1, 0, 0] });
    expect(path?.stroke?.width).toBe(2);
  });

  test('rounds a rectangle and fades it, and keeps corners for rectangles', async () => {
    const rect = shape('rect', { fill: red, cornerRadius: 30, opacity: 0.5 });
    const { displayLists } = await render([canvas([item(rect)])]);
    const commands = displayLists[0]?.commands ?? [];
    const path = commands.find((c) => c.op === 'path');
    // The radius is at most half the shorter side, so the ends are half circles.
    expect(path?.op === 'path' && path.path.segments[0]).toEqual(['M', 25, 17]);
    expect(commands).toContainEqual({ op: 'opacity', value: 0.5 });
    const round = shape('ellipse', { fill: red, cornerRadius: 3 });
    await expect(render([canvas([item(round)])])).rejects.toThrow('cornerRadius');
  });

  test('draws a line from corner to corner, so a frame of no height lies across', async () => {
    const found = await paths([
      canvas([
        item(shape('line'), 0, 0, 40, 20),
        item(shape('line', { stroke }, 't'), 0, 50, 40, 0),
      ]),
    ]);
    expect(found.map((path) => path.path.segments)).toEqual([
      [
        ['M', 10, 10],
        ['L', 50, 30],
      ],
      [
        ['M', 10, 60],
        ['L', 50, 60],
      ],
    ]);
  });

  test('draws an ellipse that touches the middle of each side', async () => {
    const [path] = await paths([canvas([item(shape('ellipse', { fill: red }))])]);
    const ends = path?.path.segments.flatMap((segment) =>
      segment.length === 1 ? [] : [segment.slice(-2)],
    );
    expect(ends).toEqual([
      [55, 27],
      [35, 37],
      [15, 27],
      [35, 17],
      [55, 27],
    ]);
  });

  test('draws nothing without a fill or a line of some width', async () => {
    const none = { stroke: { width: 0, paint: black } };
    const found = await paths([
      canvas([item(shape('rect', {})), item(shape('rect', none, 't'), 0, 40)]),
    ]);
    expect(found).toEqual([]);
  });

  test('is only set in a frame', async () => {
    const stack = { id: 'k', t: 'stack', children: [shape('rect')] } as never as Block;
    for (const body of [[shape('rect')], [canvas([item(stack)])]]) {
      await expect(render(body)).rejects.toThrow('canvas frame');
    }
  });

  test('refuses what it cannot draw', async () => {
    for (const [block, part] of [
      [shape('path', { stroke, d: 'M0 0' }), 'd'],
      [shape('line', { stroke, fill: red }), 'fill'],
      [shape('rect', { stroke: { ...stroke, dash: [0] } }), 'stroke.dash'],
    ] as const) {
      await expect(render([canvas([item(block)])])).rejects.toMatchObject({
        errors: expect.arrayContaining([expect.objectContaining({ path: `s.${part}` })]),
      });
    }
  });

  test('may not end below its canvas, also as a line of no height', async () => {
    for (const [y, h] of [
      [90, 20],
      [101, 0],
    ] as const) {
      const body = [canvas([item(shape('line'), 0, y, 40, h)])];
      await expect(render(body)).rejects.toThrow('below its canvas');
    }
  });

  test('is not stretched by what stands before it, and may be pushed', async () => {
    const text = build.paragraph('a b c d e f g h', { id: 'p' });
    const { pages } = await render([
      canvas(
        [item(text, 0, 0, 12, 10), { ...item(shape('rect'), 0, 20, 40, 10), pushDown: true }],
        500,
      ),
    ]);
    const [grown, box] = pages[0]?.content[0]?.box.children ?? [];
    expect(box?.height).toBe(10);
    expect(box?.y).toBeCloseTo(20 + (grown?.height ?? 0) - 10, 6);
  });
});
