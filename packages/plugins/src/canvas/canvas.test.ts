import { describe, expect, test } from 'bun:test';
import { type Block, build } from '@pageloom/core';
import fc from 'fast-check';
import { render, runsOf } from '../testing';
import { pushes } from './push';

const { paragraph, field, text } = build;
const frame = (x: number, y: number, w: number, h: number) => ({ x, y, w, h });
const at = (y: number, block: Block, extra: object = {}, h = 20) => ({
  frame: frame(0, y, 200, h),
  block,
  ...extra,
});
const canvas = (children: object[], height: number | 'page' = 300, id = 'c') =>
  ({ id, t: 'canvas', height, children }) as never as Block;
const line = (id: string, value = id) => paragraph(value, { id });
const lines = (id: string, count: number) =>
  ({
    id,
    t: 'stack',
    children: Array.from({ length: count }, (_, i) => line(`${id}${i}`)),
  }) as never as Block;
const boxes = async (...args: Parameters<typeof render>) => {
  const result = await render(...args);
  const [box] = result.pages[0]?.content.map((fragment) => fragment.box) ?? [];
  return box?.children ?? [];
};

describe('canvas', () => {
  test('places each block by its frame, at its own height', async () => {
    const items = [
      { frame: frame(10, 5, 50, 40), block: line('a') },
      { frame: frame(80, 100, 120, 10), block: line('b') },
    ];
    const [a, b] = await boxes([canvas(items)]);
    expect([a?.x, a?.y, a?.width]).toEqual([10, 5, 50]);
    expect(a?.height).toBeLessThan(40);
    expect([b?.x, b?.y, b?.width]).toEqual([80, 100, 120]);
    expect(b?.height).toBeGreaterThan(10);
  });

  test('a group is a canvas of fixed height on a canvas; its items keep their places', async () => {
    const group = canvas([{ frame: frame(0, 0, 50, 40), block: line('a') }], 60, 'g');
    const [g] = await boxes([canvas([{ frame: frame(30, 20, 100, 60), block: group }])]);
    const [a] = g?.children ?? [];
    expect([g?.x, g?.y, g?.height]).toEqual([30, 20, 60]);
    expect([a?.x, a?.y, a?.width]).toEqual([0, 0, 50]);
  });

  test('pushes what asks for it by what grew above, and nothing else', async () => {
    const items = [
      at(0, lines('t', 5)),
      at(30, line('stays')),
      at(40, line('moves'), { pushDown: true }),
      at(70, line('after'), { pushDown: true }),
    ];
    const [grown, stays, moves, after] = await boxes([canvas(items)]);
    const growth = (grown?.height ?? 0) - 20;
    expect(stays?.y).toBe(30);
    expect(moves?.y).toBeCloseTo(40 + growth, 6);
    expect(after?.y).toBeCloseTo(70 + growth, 6);
  });

  test('pulls nothing up for what is empty or hidden', async () => {
    const hidden = { id: 'h', t: 'if', when: 'false', children: [line('no')] };
    const items = [
      at(0, hidden as never as Block),
      at(0, { id: 'e', t: 'stack', children: [] } as never as Block),
      at(40, line('b'), { pushDown: true }),
    ];
    const found = await boxes([canvas(items)]);
    expect(found.map((box) => box.id)).toEqual(['e', 'b']);
    expect(found[1]?.y).toBe(40);
  });

  test('carries pushes through a chain', () => {
    const item = (y: number, growth: number, pushDown = true) => ({
      frame: frame(0, y, 10, 10),
      pushDown,
      growth,
    });
    expect(pushes([item(0, 5), item(10, 3), item(20, 0), item(30, 0, false)])).toEqual([
      0, 5, 8, 0,
    ]);
    // The order the items are listed in does not matter.
    expect(pushes([item(20, 0), item(0, 5), item(10, 3)])).toEqual([8, 0, 5]);
  });

  test('never moves a pushed item over one above it', () => {
    const item = fc.record({
      y: fc.integer({ min: 0, max: 100 }),
      h: fc.integer({ min: 0, max: 30 }),
      growth: fc.integer({ min: 0, max: 30 }),
    });
    fc.assert(
      fc.property(fc.array(item, { maxLength: 12 }), (found) => {
        const items = found.map(({ y, h, growth }) => ({
          frame: frame(0, y, 10, h),
          growth,
          pushDown: true,
        }));
        const shift = pushes(items);
        for (const [i, a] of items.entries()) {
          for (const [j, b] of items.entries()) {
            if (i === j || a.frame.y + a.frame.h > b.frame.y || a.frame.y >= b.frame.y) continue;
            const end = a.frame.y + (shift[i] as number) + a.frame.h + a.growth;
            expect(b.frame.y + (shift[j] as number)).toBeGreaterThanOrEqual(end);
          }
        }
      }),
      { seed: 55 },
    );
  });

  test('is as high as the room on the page, inside header and footer', async () => {
    const [box] =
      (await render([canvas([at(0, line('a'))], 'page')], {}, 300)).pages[0]?.content.map(
        (fragment) => fragment.box,
      ) ?? [];
    expect(box?.height).toBe(300);
    const header = { default: [line('h')] };
    const result = await render([canvas([], 'page')], {}, 300, { header });
    expect(result.pages[0]?.content[0]?.box.height).toBeLessThan(300);
    await expect(
      render([line('x')], {}, 300, { header: { default: [canvas([], 'page')] } }),
    ).rejects.toThrow('c.height');
  });

  test('moves whole to the next page, and refuses what does not fit', async () => {
    const result = await render([line('a'), canvas([at(0, line('b'))], 90)], {}, 100);
    expect(result.pages).toHaveLength(2);
    await expect(render([canvas([], 200)], {}, 100)).rejects.toThrow('render.block_too_tall');
    await expect(render([canvas([at(80, lines('t', 4))], 100)])).rejects.toThrow('(t)');
    const pushed = [at(0, lines('t', 4)), at(70, line('last'), { pushDown: true })];
    await expect(render([canvas(pushed, 100)])).rejects.toThrow('(last)');
  });

  test('resolves what its items hold, one block for each', async () => {
    const rows = [{ name: 'x' }, { name: 'y' }];
    const named = paragraph([field('name'), text('!')], { id: 'n' });
    const many = { id: 'r', t: 'repeat', binding: 'rows', children: [named] };
    await expect(render([canvas([at(0, many as never as Block)])], { rows })).rejects.toThrow(
      'put several in a stack',
    );
    const inStack = { id: 's', t: 'stack', children: [many] } as never as Block;
    const result = await render([canvas([at(0, inStack)])], { rows });
    expect(runsOf(result).map((run) => run.text)).toEqual(['x!', 'y!']);
    const outer = { id: 'g', t: 'repeat', binding: 'rows', children: [canvas([at(0, named)], 40)] };
    const copies = await render([outer as never as Block], { rows });
    expect(runsOf(copies).map((run) => run.text)).toEqual(['x!', 'y!']);
  });

  test('checks the frames as written, whatever the data shows', async () => {
    const hidden = { id: 'h', t: 'if', when: 'false', children: [line('no')] } as never as Block;
    const turned = { frame: { ...frame(0, 0, 10, 10), rotation: 90 }, block: hidden };
    const far = { frame: frame(3e9, 0, 10, 10), block: line('far') };
    for (const [items, path] of [
      [[at(0, line('a')), turned], 'c.children[1].frame.rotation'],
      [[far], 'c.children[0].frame.x'],
    ] as const) {
      await expect(render([canvas([...items])])).rejects.toMatchObject({
        errors: [expect.objectContaining({ path })],
      });
    }
  });

  test('sees what is drawn below it however deep, and a page with no room', async () => {
    const rule = { id: 's', t: 'shape', kind: 'line' } as never as Block;
    const inner = canvas([{ frame: frame(0, 0, 40, 0), block: rule }], 0, 'in');
    const outer = canvas([{ frame: frame(0, 50, 40, 0), block: inner }], 20);
    await expect(render([outer])).rejects.toThrow('below its canvas');
    const header = { default: [lines('h', 20)] };
    await expect(render([canvas([], 'page')], {}, 100, { header } as never)).rejects.toThrow(
      'no room',
    );
  });

  test('works in a header, and refuses rotation, too many items and unknown blocks', async () => {
    const header = { default: [canvas([at(0, line('head'))], 30)] };
    const result = await render([line('body')], {}, 300, { header });
    expect(runsOf(result).map((run) => run.text)).toEqual(['head', 'body']);
    const turned = { frame: { ...frame(0, 0, 10, 10), rotation: 90 }, block: line('a') };
    await expect(render([canvas([turned])])).rejects.toThrow('rotation');
    const many = Array.from({ length: 2001 }, (_, i) => at(0, line(`i${i}`)));
    await expect(render([canvas(many)])).rejects.toThrow('c.children');
    const unknown = at(0, { id: 'q', t: 'address', binding: 'x', lines: 'auto' } as never as Block);
    await expect(render([canvas([unknown])])).rejects.toThrow('template.block_type');
  });
});
