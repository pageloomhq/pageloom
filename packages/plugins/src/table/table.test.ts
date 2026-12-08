import { describe, expect, test } from 'bun:test';
import { type BuiltInBlock, build, type Column } from '@pageloom/core';
import type { LayoutBox } from '@pageloom/engine';
import fc from 'fast-check';
import { render, runsOf } from '../testing';
import { fragment } from './fragment';
import { PADDING, type TableBox } from './layout';
import { tableWidths } from './widths';

const COLUMNS: Column[] = [
  build.column('Item', { path: 'name' }),
  build.column('Qty', { path: 'qty', width: 50, align: 'end' }),
];
type Options = Partial<Extract<BuiltInBlock, { t: 'table' }>>;
const table = (options: Options = {}) =>
  build.block({ t: 'table', id: 't', binding: 'items', columns: COLUMNS, ...options });
const data = (count: number) => ({
  items: Array.from({ length: count }, (_, i) => ({ name: `Item ${i}`, qty: i })),
});
const texts = async (...args: Parameters<typeof render>) => {
  const result = await render(...args);
  return result.pages.map((_, page) => runsOf(result, page).map((run) => run.text));
};

describe('table', () => {
  test('reports a format that cannot work even without rows', async () => {
    const columns = [build.column('Day', { path: 'd', format: { type: 'date', locale: 'x-y-' } })];
    await expect(render([table({ columns })], { items: [] })).rejects.toThrow('columns[0].format');
  });

  test('formats its columns and takes a computed list', async () => {
    const columns = [
      build.column('Item', { path: 'name' }),
      build.column('Due', { path: 'due', format: 'date' }),
      build.column('Price', { path: 'price', format: { type: 'number', decimals: 2 } }),
    ];
    const block = table({ columns, binding: 'rows' });
    const items = [{ name: 'a', due: '2026-01-05', price: 2.5 }];
    const result = await render([block], { items }, 600, {}, { rows: 'items' });
    expect(runsOf(result).map((run) => run.text)).toEqual([
      'Item',
      'Due',
      'Price',
      'a',
      'Jan 5, 2026',
      '2.50',
    ]);
  });

  test('moves the links of its cells with their text, on every page they repeat on', async () => {
    const link = 'https://example.com';
    const columns = [build.column([build.text('Head', { link })], { path: 'name' })];
    const result = await render([table({ columns })], data(30), 120);
    expect(result.pages.length).toBeGreaterThan(1);
    for (const list of result.displayLists) {
      const [found] = list.commands.flatMap((c) => (c.op === 'link' ? [c] : []));
      const [head] = list.commands.flatMap((c) => (c.op === 'text' ? [c.run] : []));
      expect(found?.target).toEqual({ url: link });
      expect(found?.rect.x).toBeCloseTo(head?.x[0] as number, 4);
    }
  });

  test('moves underlines and strikes with the text of their cells', async () => {
    const marks = { underline: true, strike: true };
    const columns = [build.column([build.text('Head', marks)], { path: 'name' })];
    const result = await render([table({ columns })], data(1));
    const [header] = result.pages[0]?.content[0]?.box.children ?? [];
    const [line] = header?.children[0]?.lines ?? [];
    expect(line?.decorations).toHaveLength(2);
    for (const stroke of line?.decorations ?? []) {
      expect(stroke.x).toBeCloseTo(line?.runs[0]?.x[0] as number, 4);
    }
  });

  test('sets a header and one row for each item, in its columns', async () => {
    const result = await render([table()], data(2));
    expect(runsOf(result).map((run) => run.text)).toEqual([
      'Item',
      'Qty',
      'Item 0',
      '0',
      'Item 1',
      '1',
    ]);
    const rows = result.pages[0]?.content[0]?.box.children ?? [];
    expect(rows[0]?.children.map((cell) => [cell.x, cell.width])).toEqual([
      [0, 150],
      [150, 50],
    ]);
    const [name, , , qty] = runsOf(result);
    expect(name?.x[0]).toBe(10 + PADDING);
    // Aligned to the end of the last column.
    expect(qty?.x[0]).toBeGreaterThan(210 - PADDING - 10);
  });

  test('shades the header and draws a border round every cell', async () => {
    const result = await render([table()], data(1));
    const paths = result.displayLists[0]?.commands.flatMap((c) => (c.op === 'path' ? [c] : []));
    expect(paths?.map((path) => path.fill !== undefined)).toEqual([true, true, false, false]);
    expect(paths?.every((path) => path.stroke?.width === 0.5)).toBe(true);
  });

  test('breaks between rows, repeats the header and loses nothing', async () => {
    const pages = await texts([table()], data(40), 120);
    expect(pages.length).toBeGreaterThan(2);
    for (const page of pages) expect(page.slice(0, 2)).toEqual(['Item', 'Qty']);
    const names = pages.flatMap((page) => page.filter((text) => text.startsWith('Item ')));
    expect(names).toEqual(data(40).items.map((item) => item.name));
    // At least two rows on each page.
    for (const page of pages) expect(page.length).toBeGreaterThanOrEqual(6);
  });

  test('shows the header once if it does not repeat', async () => {
    const pages = await texts([table({ repeatHeaderRows: false })], data(20), 120);
    expect(pages.flat().filter((text) => text === 'Qty')).toHaveLength(1);
  });

  test('moves to the next page instead of leaving the header alone', async () => {
    // Four lines leave room for the header, but not for a row under it.
    const above = ['a', 'b', 'c', 'd'].map((id) => build.paragraph('text', { id }));
    const result = await render([...above, table({ minRowsBottom: 1 })], data(2), 90);
    expect(result.pages.map((page) => page.content.map((f) => f.box.id))).toEqual([
      ['a', 'b', 'c', 'd'],
      ['t'],
    ]);
  });

  test('shows an empty row or nothing for an empty list', async () => {
    const shown = await render([table()], data(0));
    expect(shown.pages[0]?.content[0]?.box.children).toHaveLength(2);
    const hidden = await render([table({ whenEmpty: 'hide' })], data(0));
    expect(hidden.pages[0]?.content[0]?.box).toMatchObject({ height: 0, children: [] });
  });

  test('does not count a header shown once towards the minimum rows', async () => {
    const result = await render([table({ repeatHeaderRows: false })], data(6), 100);
    for (const page of result.pages) {
      const rows = page.content[0]?.box.children.filter((row) => row.kind === 'row') ?? [];
      expect(rows.length).toBeGreaterThanOrEqual(2);
    }
  });

  test('lays out an empty list without headers, one line high', async () => {
    const empty = await render([table({ headerRows: 0 })], data(0));
    const one = await render([table({ headerRows: 0 })], data(1));
    const height = (result: typeof one) => result.pages[0]?.content[0]?.box.height;
    expect(height(empty)).toBeCloseTo(height(one) as number, 6);
  });

  test('accepts defaults that are spelled out', async () => {
    const options: Options = {
      headerColumn: false,
      rowHeights: [],
      continuationRows: {},
      rowStyleWhen: [],
      footer: 'lastPage',
      allowRowSplit: true,
    };
    await expect(render([table(options)], data(1))).resolves.toBeDefined();
  });

  test('rejects a row taller than a page and inherited properties as data', async () => {
    const tall = { items: [{ name: 'tall '.repeat(200), qty: 1 }] };
    await expect(render([table()], tall, 100)).rejects.toThrow('render.block_too_tall');
    await expect(render([table({ binding: '__proto__' })], {})).rejects.toThrow('data.required');
    await expect(render([table({ binding: 'items.length' })], data(1))).rejects.toThrow();
  });

  test('reports wrong data and what it does not render', async () => {
    const cases: [Options, object, string][] = [
      [{}, {}, 'data.required'],
      [{}, { items: 1 }, 'data.type'],
      [{}, { items: [{ name: 'a' }] }, 'items.0.qty'],
      [{ carryForward: 'qty' }, data(1), 't.carryForward'],
      [{ headerRows: 2 }, data(1), 't.headerRows'],
      [{ footer: 'everyPage' }, data(1), 't.footer'],
      [{ columns: [{ align: 'stretch' }] }, data(1), 'align'],
      [{ columns: [{ cell: [{ r: 'pageNumber' }] }] }, data(1), 'runs in a column'],
      [{ columns: [{ cell: [build.field('missing')] }] }, data(1), 'data.required'],
      [{ columns: [{ width: 300 }] }, data(1), 'do not fit'],
    ];
    for (const [options, values, reason] of cases) {
      await expect(render([table(options)], values as never)).rejects.toThrow(reason);
    }
  });

  test('sets cell runs from each item, with fields formatted and marks kept', async () => {
    const cell = [
      build.text('#'),
      build.field('qty', { format: { type: 'number', decimals: 1 }, marks: { color: '#cc0000' } }),
      build.text(' of '),
      build.field('name'),
    ];
    const columns = [build.column('Row', { cell })];
    const result = await render([table({ columns })], data(2));
    const runs = runsOf(result);
    expect(runs.map((run) => run.text)).toEqual([
      'Row',
      '#',
      '0.0',
      ' of Item 0',
      '#',
      '1.0',
      ' of Item 1',
    ]);
    expect(runs[2]?.color).not.toEqual(runs[1]?.color);
  });

  test('sets a footer row once, after the last row, with no break before it', async () => {
    const columns = [
      build.column('Item', { path: 'name', footer: [build.text('Total')] }),
      build.column('Qty', { path: 'qty', width: 50, footer: [build.field('total')] }),
    ];
    const pages = await texts([table({ columns })], { ...data(40), total: 780 }, 120);
    expect(pages.length).toBeGreaterThan(1);
    for (const page of pages.slice(0, -1)) expect(page).not.toContain('Total');
    expect(pages.at(-1)?.slice(-4)).toEqual(['Item 39', '39', 'Total', '780']);
    const none = await texts([table({ columns, footer: 'none' })], { ...data(2), total: 1 });
    expect(none.flat()).not.toContain('Total');
  });

  test('keeps no room in other fill columns for the minimum of one', async () => {
    const columns = [
      build.column('Item', { path: 'name', min: 120 }),
      build.column('Qty', { path: 'qty', width: 'auto' }),
      build.column('Code', { path: 'qty', min: 40 }),
    ];
    const result = await render([table({ columns })], data(1));
    const cells = result.pages[0]?.content[0]?.box.children[0]?.children ?? [];
    expect(cells[0]?.width).toBeCloseTo(120);
    expect(cells.reduce((sum, cell) => sum + cell.width, 0)).toBeCloseTo(200);
  });

  test('styles the rows whose rule holds', async () => {
    const rowStyleWhen = [{ when: 'qty > 0', style: { color: '#cc0000' } }];
    const result = await render([table({ rowStyleWhen })], data(2));
    const runs = runsOf(result);
    const color = (text: string) => runs.find((run) => run.text === text)?.color;
    expect(color('Item 1')).not.toEqual(color('Item 0'));
    expect(color('1')).toEqual(color('Item 1'));
  });
});

test('shares what fixed and percentage widths leave', () => {
  const none = () => ({ min: 0, max: 0 });
  const widths = tableWidths(
    [{ width: 20 }, { width: '25%' }, {}, { width: 'fill' }],
    100,
    none,
    't',
  );
  expect(widths).toEqual([20, 25, 27.5, 27.5]);
});

test('gives auto columns what their content needs, and no column less than its minimum', () => {
  const content = (column: number) => (column === 1 ? { min: 10, max: 30 } : { min: 0, max: 0 });
  // The auto column takes its widest; the fill columns share the rest.
  expect(tableWidths([{}, { width: 'auto' }, {}], 100, content, 't')).toEqual([35, 30, 35]);
  // A fill column under its minimum gets it, and the other fill column the rest.
  expect(tableWidths([{ min: 50 }, { width: 'auto' }, {}], 100, content, 't')).toEqual([
    50, 30, 20,
  ]);
  // A column of a set width keeps it, whatever its minimum.
  expect(tableWidths([{ width: 20, min: 40 }, {}], 100, content, 't')).toEqual([20, 80]);
  expect(() => tableWidths([{ min: 60 }, { min: 60 }], 100, content, 't')).toThrow('do not fit');
});

test('any break divides the rows without losing or moving one', () => {
  const heights = fc.array(fc.integer({ min: 1, max: 40 }), { minLength: 2, maxLength: 20 });
  fc.assert(
    fc.property(heights, fc.nat(), (sizes, pick) => {
      let y = 0;
      const rows = sizes.map((height, i) => {
        const row = { id: `r${i}`, y, height } as LayoutBox<never>;
        y += height;
        return row;
      });
      const breaks = rows
        .slice(1)
        .map((row) => ({ at: row.y, cost: 0, kind: 'between-rows' as const }));
      const box = { height: y, children: rows, breaks } as unknown as TableBox;
      // The later part is divided again and again, as the paginator does.
      const parts: TableBox[] = [];
      let rest = box;
      while (rest.breaks.length > 0) {
        const chosen = rest.breaks[pick % rest.breaks.length] as (typeof breaks)[number];
        const [head, tail] = fragment(rest, chosen);
        expect(head.height + tail.height).toBe(rest.height);
        expect(head.breaks.length + tail.breaks.length).toBe(rest.breaks.length - 1);
        expect(tail.children[0]?.y).toBe(0);
        parts.push(head);
        rest = tail;
      }
      parts.push(rest);
      expect(parts.flatMap((part) => part.children.map((row) => row.id))).toEqual(
        rows.map((row) => row.id),
      );
    }),
  );
});
