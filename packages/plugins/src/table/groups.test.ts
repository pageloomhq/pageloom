import { describe, expect, test } from 'bun:test';
import { type Block, type BuiltInBlock, build } from '@pageloom/core';
import fc from 'fast-check';
import { render, runsOf } from '../testing';

type Options = Partial<Extract<BuiltInBlock, { t: 'table' }>>;
const COLUMNS = [
  build.column('Item', { path: 'name' }),
  build.column('Qty', { path: 'qty', width: 60, align: 'end', format: 'integer' }),
];
const table = (options: Options = {}): Block =>
  build.block({ t: 'table', id: 't', binding: 'items', columns: COLUMNS, ...options });
/** `sizes[g]` items in group `g`, each with the quantity 1. */
const grouped = (sizes: number[]) => ({
  items: sizes.flatMap((size, g) =>
    Array.from({ length: size }, (_, i) => ({
      team: `Team ${g}`,
      name: `G${g} item ${i}`,
      qty: 1,
    })),
  ),
});
const texts = async (...args: Parameters<typeof render>) => {
  const result = await render(...args);
  return result.pages.map((_, page) => runsOf(result, page).map((run) => run.text));
};
const groups = {
  by: 'team',
  header: [build.field('team')],
  subtotal: { label: [build.text('Total')], columns: ['qty'] },
};

describe('groups', () => {
  test('sets a heading over each run of equal values, and a subtotal under it', async () => {
    const [page] = await texts([table({ groups })], grouped([2, 3]));
    expect(page).toEqual([
      'Item',
      'Qty',
      'Team 0',
      'G0 item 0',
      '1',
      'G0 item 1',
      '1',
      'Total',
      '2',
      'Team 1',
      'G1 item 0',
      '1',
      'G1 item 1',
      '1',
      'G1 item 2',
      '1',
      'Total',
      '3',
    ]);
  });

  test('heads a group with its value when it has no header, and takes the subtotal only if asked', async () => {
    const [page] = await texts([table({ groups: { by: 'team' } })], grouped([1, 1]));
    expect(page).toEqual(['Item', 'Qty', 'Team 0', 'G0 item 0', '1', 'Team 1', 'G1 item 0', '1']);
  });

  test('starts a group again where a value comes back', async () => {
    const data = { items: ['a', 'b', 'a'].map((team, i) => ({ team, name: `n${i}`, qty: 1 })) };
    const [page] = await texts([table({ groups: { by: 'team' } })], data);
    expect(page?.filter((text) => text.length === 1)).toEqual(['a', '1', 'b', '1', 'a', '1']);
  });

  test('adds nothing for an empty list, and refuses a subtotal of no column', async () => {
    const [page] = await texts([table({ groups })], { items: [] });
    expect(page).toEqual(['Item', 'Qty']);
    const bad = { ...groups, subtotal: { columns: ['nope'] } };
    await expect(render([table({ groups: bad })], grouped([1]))).rejects.toThrow('subtotal');
  });

  test('keeps a heading with its first row, a subtotal with its last, and repeats a heading over the rest', async () => {
    const pages = await texts([table({ groups })], grouped([14, 9, 20]), 200);
    expect(pages.length).toBeGreaterThan(2);
    for (const [at, page] of pages.entries()) {
      const body = page.slice(2);
      // Never a heading last, or a subtotal first.
      expect(body.at(-1)).not.toMatch(/^Team \d$/);
      expect(body[0]).not.toBe('Total');
      expect(body[0]).not.toMatch(/^\d+$/);
      // A page that starts inside a group starts with its heading.
      if (at > 0 && body[0]?.includes('item'))
        throw new Error(`page ${at} starts without a heading`);
    }
    const sums = pages.flatMap((page) =>
      page.flatMap((text, i) => (page[i - 1] === 'Total' ? [Number(text)] : [])),
    );
    expect(sums).toEqual([14, 9, 20]);
  });

  test('does not add subtotals to a carried total', async () => {
    const pages = await texts([table({ groups, carryForward: 'qty' })], grouped([14, 9]), 200);
    const carried = pages.flatMap((page) => {
      const at = page.indexOf('Carried forward');
      return at < 0 ? [] : [Number(page[at + 1])];
    });
    let shown = 0;
    const expected = pages.slice(0, -1).map((page) => {
      shown += page.filter((text) => text.includes(' item ')).length;
      return shown;
    });
    expect(carried).toEqual(expected);
  });

  test('sums as the engine does, whatever the sizes', async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.array(fc.integer({ min: 1, max: 12 }), { minLength: 1, maxLength: 6 }),
        async (sizes) => {
          const pages = await texts([table({ groups })], grouped(sizes), 220);
          const sums = pages.flatMap((page) =>
            page.flatMap((text, i) => (page[i - 1] === 'Total' ? [Number(text)] : [])),
          );
          expect(sums).toEqual(sizes);
        },
      ),
      { numRuns: 25 },
    );
  });
});

describe('columns from data', () => {
  const months = ['Jan', 'Feb', 'Mar'];
  const columnsFrom = {
    binding: 'months',
    header: [build.field('label')],
    cell: [build.field('sales.$column')],
  };
  const data = {
    months: months.map((label) => ({ label })),
    items: [
      { name: 'Tea', qty: 4, sales: [1, 2, 3] },
      { name: 'Jam', qty: 9, sales: [4, 5, 6] },
    ],
  };

  test('adds a column for each item, after the column named or at the end', async () => {
    const [page] = await texts([table({ columnsFrom })], data);
    expect(page).toEqual([
      'Item',
      'Qty',
      'Jan',
      'Feb',
      'Mar',
      'Tea',
      '4',
      '1',
      '2',
      '3',
      'Jam',
      '9',
      '4',
      '5',
      '6',
    ]);
    const [middle] = await texts(
      [table({ columnsFrom: { ...columnsFrom, insertAfter: 'name' } })],
      data,
    );
    expect(middle?.slice(0, 5)).toEqual(['Item', 'Jan', 'Feb', 'Mar', 'Qty']);
  });

  test('adds none for an empty list, and refuses more than its cap', async () => {
    const [page] = await texts([table({ columnsFrom })], { ...data, months: [] });
    expect(page?.slice(0, 2)).toEqual(['Item', 'Qty']);
    await expect(
      render([table({ columnsFrom: { ...columnsFrom, max: 2 } })], data),
    ).rejects.toThrow('columnsFrom');
    const wide = { ...data, months: Array.from({ length: 13 }, (_, i) => ({ label: `m${i}` })) };
    await expect(render([table({ columnsFrom })], wide)).rejects.toThrow('13 columns');
  });

  test('refuses an insertion after a column that is not there, and static tables refuse both', async () => {
    await expect(
      render([table({ columnsFrom: { ...columnsFrom, insertAfter: 'zzz' } })], data),
    ).rejects.toThrow('insertAfter');
    const fixed = build.block({
      t: 'table',
      id: 's',
      columns: [{}, {}],
      rows: [[{ blocks: [] }, { blocks: [] }]],
      columnsFrom,
    });
    await expect(render([fixed], {})).rejects.toThrow('columnsFrom');
  });
});
