import { describe, expect, test } from 'bun:test';
import { type Block, type BuiltInBlock, build, type TableCell } from '@pageloom/core';
import type { LayoutBox } from '@pageloom/engine';
import fc from 'fast-check';
import { render, runsOf } from '../testing';
import type { TableBlock } from './data';
import { gridOf } from './static';

type Options = Partial<Extract<BuiltInBlock, { t: 'table' }>>;
type Row = (TableCell | null)[];
const cell = (text: string, options: Omit<TableCell, 'blocks'> = {}): TableCell => ({
  blocks: [build.paragraph(text)],
  ...options,
});
const table = (rows: Row[], options: Options = {}): Block =>
  build.block({ t: 'table', id: 't', columns: [{}, {}], rows, ...options });
const texts = async (...args: Parameters<typeof render>) => {
  const result = await render(...args);
  return result.pages.map((_, page) => runsOf(result, page).map((run) => run.text));
};
const tableBox = async (...args: Parameters<typeof render>) => {
  const result = await render(...args);
  return result.pages[0]?.content[0]?.box as LayoutBox;
};

describe('static table', () => {
  test('sets the blocks of its cells, with their fields and conditions', async () => {
    const rows: Row[] = [
      [cell('Name'), cell('Value')],
      [
        { blocks: [build.paragraph(['Hi ', build.field('who')])] },
        {
          blocks: [
            build.block({
              t: 'if',
              when: 'show',
              children: [build.paragraph('shown')],
              else: [build.paragraph('hidden')],
            }),
          ],
        },
      ],
    ];
    const pages = await texts([table(rows)], { who: 'Ann', show: true });
    expect(pages).toEqual([['Name', 'Value', 'Hi Ann', 'shown']]);
  });

  test('repeats all its header rows, and breaks only between rows no merge joins', async () => {
    const rows: Row[] = [
      [cell('Head'), cell('One')],
      [cell('Sub'), cell('Two')],
    ];
    for (let i = 0; i < 30; i++) {
      // Every third row is merged with the one under it.
      if (i % 3 === 0) rows.push([cell(`A${i}`, { rowspan: 2 }), cell(`B${i}`)]);
      else if (i % 3 === 1) rows.push([null, cell(`B${i}`)]);
      else rows.push([cell(`A${i}`), cell(`B${i}`)]);
    }
    const pages = await texts([table(rows, { headerRows: 2 })], {}, 140);
    expect(pages.length).toBeGreaterThan(2);
    for (const page of pages) expect(page.slice(0, 4)).toEqual(['Head', 'One', 'Sub', 'Two']);
    const body = pages.flatMap((page) => page.slice(4));
    expect(body.filter((text) => text.startsWith('B'))).toHaveLength(30);
    // A merged cell's rows are on its page.
    for (const page of pages) {
      for (const text of page) {
        const i = Number(text.slice(1));
        if (text.startsWith('A') && i % 3 === 0) expect(page).toContain(`B${i + 1}`);
      }
    }
  });

  test('gives a merged cell the width of its columns and the height of its rows', async () => {
    const rows: Row[] = [
      [cell('Wide', { colspan: 2 }), null],
      [cell('Tall', { rowspan: 2, valign: 'bottom' }), cell('a')],
      [null, cell('b')],
    ];
    const box = await tableBox([table(rows, { headerRows: 0 })]);
    const [first, second, third] = box.children;
    expect(first?.children[0]?.width).toBeCloseTo(200);
    const tall = second?.children[0];
    expect(tall?.height).toBeCloseTo((second?.height ?? 0) + (third?.height ?? 0));
    // At the bottom: its paragraph ends at the cell's padding.
    const inner = tall?.children[0];
    expect((inner?.y ?? 0) + (inner?.height ?? 0)).toBeCloseTo((tall?.height ?? 0) - 4);
  });

  test('makes the last of its rows higher for a merged cell that needs more', async () => {
    const tall = { blocks: ['1', '2', '3', '4'].map((t) => build.paragraph(t)), rowspan: 2 };
    const rows: Row[] = [
      [tall, cell('a')],
      [null, cell('b')],
    ];
    const box = await tableBox([table(rows, { headerRows: 0 })]);
    const [first, second] = box.children;
    expect(second?.height).toBeGreaterThan(first?.height ?? 0);
    expect(box.breaks).toEqual([]);
  });

  test('takes minimum and exact row heights', async () => {
    const rows: Row[] = [
      [cell('a'), cell('b')],
      [cell('c'), cell('d')],
    ];
    const rowHeights = [
      { mode: 'min' as const, value: 50 },
      { mode: 'exact' as const, value: 30 },
    ];
    const box = await tableBox([table(rows, { headerRows: 0, rowHeights })]);
    expect(box.children.map((row) => row.height)).toEqual([50, 30]);
    const small = [{ mode: 'auto' as const }, { mode: 'exact' as const, value: 5 }];
    await expect(render([table(rows, { headerRows: 0, rowHeights: small })])).rejects.toThrow(
      'taller than its exact height',
    );
  });

  test('draws a border set on a cell over its neighbour, and its background', async () => {
    const red = { width: 2, paint: { kind: 'solid' as const, color: '#ff0000' } };
    const blue = { kind: 'solid' as const, color: '#0000ff' };
    const rows: Row[] = [[cell('a', { borders: { right: red }, background: blue }), cell('b')]];
    const result = await render([table(rows, { headerRows: 0 })]);
    const paths = result.displayLists[0]?.commands.flatMap((c) => (c.op === 'path' ? [c] : []));
    const reds = paths?.filter(
      (c) => c.stroke?.paint.kind === 'solid' && c.stroke.paint.color[0] === 1,
    );
    expect(reds).toHaveLength(1);
    expect(reds?.[0]?.path.segments).toEqual([
      ['M', 110, 10],
      ['L', 110, expect.any(Number)],
    ]);
    // The neighbour leaves out its own line on that edge: three sides, and an outline for none.
    const strokes = paths?.filter((c) => c.stroke) ?? [];
    expect(strokes).toHaveLength(4 + 3);
    expect(paths?.some((c) => c.fill?.kind === 'solid' && c.fill.color[2] === 1)).toBe(true);
  });

  test('tags header rows by column and the header column by row', async () => {
    const rows: Row[] = [
      [cell('h1'), cell('h2')],
      [cell('r1'), cell('v1')],
    ];
    const box = await tableBox([table(rows, { headerColumn: true })]);
    const tags = box.children.map((row) => row.children.map((c) => c.tag));
    expect(tags).toEqual([
      [
        { role: 'TH', scope: 'Column' },
        { role: 'TH', scope: 'Column' },
      ],
      [{ role: 'TH', scope: 'Row' }, { role: 'TD' }],
    ]);
  });

  test.each<[Options, string]>([
    [{ rows: [[cell('a')]] }, 'places for 2 columns'],
    [{ rows: [[cell('a'), null]] }, 'No merge covers'],
    [{ rows: [[cell('a', { colspan: 2 }), cell('b')]] }, 'must be null'],
    [{ rows: [[cell('a', { rowspan: 2 }), cell('b')]] }, 'past the table'],
    [
      {
        rows: [
          [cell('a', { rowspan: 2 }), cell('b')],
          [null, cell('c')],
        ],
      },
      'joins header rows',
    ],
    [{ rows: [[cell('a'), cell('b')]], binding: 'items' }, 'not both'],
    [{ rows: [[cell('a', { align: 'center' }), cell('b')]] }, 'Align the blocks'],
    [{ rows: [[cell('a'), cell('b')]], columns: [{ path: 'x' }, {}] }, 'cells in its rows'],
    [{ rows: [[cell('a'), cell('b')]], rowHeights: [{ mode: 'exact' }] }, 'needs a value'],
    [{ rows: [] }, 'without rows'],
  ])('refuses %j', async (options, message) => {
    await expect(render([table([], options)], { items: [] })).rejects.toThrow(message);
  });
});

test('a grid of random merges is covered once, place by place', () => {
  const merges = fc.array(
    fc.record({
      row: fc.nat(5),
      column: fc.nat(3),
      rowspan: fc.integer({ min: 1, max: 3 }),
      colspan: fc.integer({ min: 1, max: 3 }),
    }),
    { maxLength: 6 },
  );
  fc.assert(
    fc.property(merges, (wanted) => {
      // Lay the merges that fit and do not overlap on a 6 by 4 grid, single cells elsewhere.
      const taken = Array.from({ length: 6 }, () => Array.from({ length: 4 }, () => false));
      const rows: Row[] = Array.from({ length: 6 }, () => Array.from({ length: 4 }, () => null));
      for (const { row, column, rowspan, colspan } of wanted) {
        if (row + rowspan > 6 || column + colspan > 4) continue;
        let free = true;
        for (let i = row; i < row + rowspan; i++) {
          for (let j = column; j < column + colspan; j++) if (taken[i]?.[j]) free = false;
        }
        if (!free) continue;
        for (let i = row; i < row + rowspan; i++) {
          for (let j = column; j < column + colspan; j++) taken[i]![j] = true;
        }
        rows[row]![column] = cell('m', { rowspan, colspan });
      }
      for (let i = 0; i < 6; i++) {
        for (let j = 0; j < 4; j++) if (!taken[i]?.[j]) rows[i]![j] = cell('s');
      }
      const block = {
        id: 't',
        t: 'table',
        columns: [{}, {}, {}, {}],
        rows,
        headerRows: 0,
      } as TableBlock;
      const { cells, problems } = gridOf(block);
      expect(problems).toEqual([]);
      const area = cells.reduce((sum, { rowspan, colspan }) => sum + rowspan * colspan, 0);
      expect(area).toBe(24);
    }),
  );
});
