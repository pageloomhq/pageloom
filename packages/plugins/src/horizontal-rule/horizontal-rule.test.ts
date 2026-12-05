import { describe, expect, test } from 'bun:test';
import { type Block, build } from '@pageloom/core';
import { render, runsOf } from '../testing';

const { paragraph } = build;
const rule = (id = 'hr', extra: object = {}) =>
  ({ id, t: 'horizontalRule', ...extra }) as never as Block;
const line = (id: string) => paragraph(id, { id });
const paths = async (...args: Parameters<typeof render>) => {
  const result = await render(...args);
  return result.displayLists.flatMap((list) =>
    list.commands.flatMap((c) => (c.op === 'path' ? [c] : [])),
  );
};
const ends = (path: Awaited<ReturnType<typeof paths>>[number]) =>
  path.path.segments.map((segment) => segment.slice(1));

describe('horizontal rule', () => {
  test('draws a line across the page, with room above and below', async () => {
    const result = await render([line('a'), rule(), line('b')]);
    const [a, hr, b] = result.pages[0]?.content.map((fragment) => fragment.box) ?? [];
    expect(hr?.height).toBe(8.75);
    expect(b?.y).toBeCloseTo((a?.y ?? 0) + (a?.height ?? 0) + 8.75, 6);
    const [path] = await paths([rule()]);
    expect(ends(path as NonNullable<typeof path>)).toEqual([
      [10, 14.375],
      [210, 14.375],
    ]);
    expect(path?.stroke).toEqual({ paint: { kind: 'solid', color: [0, 0, 0] }, width: 0.75 });
  });

  test('takes its colour and room from its style, and from conditions', async () => {
    const styled = rule('hr', {
      styleWhen: [{ when: 'true', style: { color: '#ff0000', spaceBefore: 0, spaceAfter: 1 } }],
    });
    const result = await render([styled]);
    expect(result.pages[0]?.content[0]?.box.height).toBe(1.75);
    const [path] = await paths([styled]);
    expect(path?.stroke?.paint).toEqual({ kind: 'solid', color: [1, 0, 0] });
  });

  test('is as wide as what holds it, in a stack, row or grid', async () => {
    const pad = { top: 0, right: 5, bottom: 0, left: 5 };
    const stack = { id: 's', t: 'stack', padding: pad, children: [rule()] } as never as Block;
    const [inStack] = await paths([stack]);
    expect(ends(inStack as NonNullable<typeof inStack>).map(([x]) => x)).toEqual([15, 205]);
    const row = { id: 'r', t: 'row', children: [rule(), line('b')] } as never as Block;
    const [inRow] = await paths([row]);
    expect(ends(inRow as NonNullable<typeof inRow>).map(([x]) => x)).toEqual([10, 110]);
  });

  test('takes the width of what shares an auto column, and none alone there', async () => {
    const stack = { id: 's', t: 'stack', children: [line('Title'), rule()] } as never as Block;
    const row = (child: Block) =>
      ({ id: 'r', t: 'row', widths: ['auto'], children: [child, line('rest')] }) as never as Block;
    const [shared] = await paths([row(stack)]);
    const [from = [], to = []] = ends(shared as NonNullable<typeof shared>);
    expect((to[0] as number) - (from[0] as number)).toBeLessThan(60);
    expect(await paths([row(rule())])).toEqual([]);
  });

  test('moves to the next page whole, and works in headers', async () => {
    const body = [line('a'), line('b'), line('c'), rule(), line('d')];
    const result = await render(body, {}, 50);
    expect(result.pages.length).toBeGreaterThan(1);
    expect(result.pages.flatMap((page) => page.content.map((f) => f.box.id))).toContain('hr');
    const header = { default: [rule('top')] };
    expect(await paths([line('x')], {}, 600, { header })).toHaveLength(1);
    expect(runsOf(await render([line('x'), rule()])).map((run) => run.text)).toEqual(['x']);
  });
});
