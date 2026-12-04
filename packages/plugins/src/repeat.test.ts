import { describe, expect, test } from 'bun:test';
import { type Block, build } from '@pageloom/core';
import fc from 'fast-check';
import { render, runsOf } from './testing';

const { paragraph, field, text } = build;

const repeat = (binding: string, children: Block[], rules: object = {}, id = 'r') =>
  ({ id, t: 'repeat', binding, children, ...rules }) as never as Block;
const line = (...paths: string[]) =>
  paragraph(
    paths.flatMap((path, i) => [...(i > 0 ? [text('|')] : []), field(path)]),
    { id: `l${paths.length}` },
  );
const shown = async (...args: Parameters<typeof render>) => {
  const result = await render(...args);
  return result.pages.flatMap((_, page) => {
    const lines = result.pages[page]?.content.map((fragment) => fragment.box) ?? [];
    return lines.map((box) => (box.lines ?? []).flatMap((l) => l.runs.map((r) => r.text)).join(''));
  });
};

const data = {
  title: 'T',
  rows: [
    { name: 'b', n: 2, tags: ['x'] },
    { name: 'a', n: 3, tags: [] },
    { name: 'c', n: 1, tags: ['y', 'z'] },
    { name: 'd', n: null, tags: [] },
  ],
};

describe('repeat', () => {
  test('shows its children for each item, reading the item', async () => {
    expect(
      await shown([repeat('rows', [line('name', '$index', '$count', '$root.title')])], data),
    ).toEqual(['b|0|4|T', 'a|1|4|T', 'c|2|4|T', 'd|3|4|T']);
    expect(await shown([repeat('rows', [line('$first', '$last', '$parent.title')])], data)).toEqual(
      ['true|false|T', 'false|false|T', 'false|false|T', 'false|true|T'],
    );
  });

  test('keeps the items a condition holds for, and sorts them', async () => {
    const names = (rules: object) => shown([repeat('rows', [line('name')], rules)], data);
    expect(await names({ where: 'n != null' })).toEqual(['b', 'a', 'c']);
    expect(await names({ sortBy: 'n' })).toEqual(['c', 'b', 'a', 'd']);
    expect(await names({ sortBy: '-(n == null ? 0 : n)' })).toEqual(['a', 'b', 'c', 'd']);
    expect(await names({ sortBy: 'name' })).toEqual(['a', 'b', 'c', 'd']);
    const placed = repeat('rows', [line('name', '$index', '$count')], {
      where: 'n > 1 or $index == 2',
      sortBy: 'name',
    });
    const some = { rows: data.rows.slice(0, 3) };
    expect(await shown([placed], some)).toEqual(['a|0|3', 'b|1|3', 'c|2|3']);
  });

  test('nests, and gives each copy an ID of its own', async () => {
    const inner = repeat('tags', [line('$parent.name', '$index')], {}, 'i');
    const body = [repeat('rows', [line('name'), inner])];
    expect(await shown(body, data)).toEqual(['b', 'b|0', 'a', 'c', 'c|0', 'c|1', 'd']);
    const result = await render(body, data);
    const ids = result.pages.flatMap((page) => page.content.map((fragment) => fragment.box.id));
    expect(ids).toEqual(['l1~0', 'l2~0~0', 'l1~1', 'l1~2', 'l2~2~0', 'l2~2~1', 'l1~3']);
  });

  test('decides conditions inside it by each item', async () => {
    const big = { id: 'c', t: 'if', when: 'n > 1', children: [line('name')] } as never as Block;
    const some = { rows: data.rows.slice(0, 3) };
    expect(await shown([repeat('rows', [big])], some)).toEqual(['b', 'a']);
  });

  test('binds a table inside it to a list of its item', async () => {
    const table = build.block({
      t: 'table',
      id: 't',
      binding: 'lines',
      columns: [build.column('Item', { path: 'what' })],
    });
    const orders = [{ lines: [{ what: 'pen' }] }, { lines: [{ what: 'ink' }, { what: 'pad' }] }];
    const result = await render([repeat('orders', [table])], { orders });
    expect(runsOf(result).map((run) => run.text)).toEqual(['Item', 'pen', 'Item', 'ink', 'pad']);
  });

  test('names what is missing from the top of the payload', async () => {
    const rows = [{ name: 'a' }, { name: 'b' }];
    const missing = (path: string, rules: object = {}) =>
      render([repeat('rows', [line(path)], rules)], { rows });
    await expect(missing('price')).rejects.toThrow('(rows[0].price)');
    await expect(missing('name', { where: 'price > 0' })).rejects.toThrow('(rows[0].price)');
    await expect(missing('name', { sortBy: 'name == "a"' })).rejects.toThrow('expr.type');
  });

  test('links to the copy in the same item, and from outside to the first', async () => {
    const inside = [
      paragraph([text('see', { link: '#here' })], { id: 'see' }),
      paragraph('here', { id: 'here' }),
    ];
    const outside = paragraph([text('first', { link: '#here' })], { id: 'out' });
    const result = await render([outside, repeat('rows', inside)], { rows: [{}, {}] });
    const links = result.displayLists.flatMap((list) =>
      list.commands.flatMap((c) =>
        c.op === 'link' && 'blockId' in c.target ? [c.target.blockId] : [],
      ),
    );
    expect(links).toEqual(['here~0', 'here~0', 'here~1']);
  });

  test('shows nothing for no items, and refuses what it would lose', async () => {
    expect(await shown([repeat('rows', [line('name')])], { rows: [] })).toEqual([]);
    for (const [key, value] of [
      ['groupBy', 'name'],
      ['keepTogether', true],
    ] as const) {
      const bad = repeat('rows', [line('name')], { [key]: value });
      await expect(render([bad], data)).rejects.toThrow(`r.${key}`);
    }
    await expect(render([repeat('title', [line('name')])], data)).rejects.toThrow('data.type');
  });

  test('stops when the data makes too many blocks', async () => {
    const rows = Array.from({ length: 60_000 }, () => ({}));
    const body = [repeat('rows', [paragraph('x', { id: 'x' })])];
    await expect(render(body, { rows })).rejects.toThrow('render.block_limit');
  });

  test('shows every item once, in a stable order', async () => {
    await fc.assert(
      fc.asyncProperty(fc.array(fc.integer({ min: 0, max: 3 }), { maxLength: 8 }), async (keys) => {
        const rows = keys.map((key, id) => ({ key, id }));
        const body = [repeat('rows', [line('key', 'id')], { sortBy: 'key' })];
        const expected = [...rows]
          .sort((a, b) => a.key - b.key || a.id - b.id)
          .map(({ key, id }) => `${key}|${id}`);
        expect(await shown(body, { rows })).toEqual(expected);
      }),
      { seed: 38, numRuns: 25 },
    );
  });
});
