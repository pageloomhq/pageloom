import { describe, expect, test } from 'bun:test';
import fc from 'fast-check';
import type { Block, TableCell, TemplateDocument } from '../model/types';
import { validateTemplate } from '../model/validate';
import type { CommandError } from './error';
import {
  cellOfBlock,
  clearTableCells,
  deleteTableColumn,
  deleteTableRow,
  expandCellRange,
  insertTableColumn,
  insertTableRow,
  mergeTableCells,
  newTable,
  setTableCellFormat,
  setTableColumnWidths,
  setTableRowHeights,
  splitTableCell,
  tableCellAt,
} from './tables';

type Table = Extract<Block, { t: 'table' }>;

const doc = (body: Block[]): TemplateDocument =>
  Object.freeze({
    formatVersion: 2,
    fonts: [{ id: 'body', family: 'Noto Sans', source: 'builtin' }],
    sections: [
      { id: 's', page: { size: 'A4', margins: { top: 0, right: 0, bottom: 0, left: 0 } }, body },
    ],
  }) as TemplateDocument;
const table = (template: TemplateDocument) => template.sections[0]?.body[0] as Table;
const text = (cell: TableCell | null | undefined) =>
  (cell?.blocks ?? [])
    .map((block) =>
      block.t === 'paragraph'
        ? block.runs.map((run) => (run.r === 'text' ? run.text : '')).join('')
        : '?',
    )
    .join('|');
const grid = (template: TemplateDocument) =>
  (table(template).rows ?? []).map((row) => row.map((cell) => (cell ? text(cell) || '_' : '.')));
const code = (run: () => unknown) => {
  try {
    run();
  } catch (error) {
    return (error as CommandError).code;
  }
  return 'none';
};

/** A 3 x 3 table whose cells say where they are. */
function sample(): TemplateDocument {
  const t = newTable('t', 3, 3);
  t.rows?.forEach((row, r) => {
    row.forEach((cell, c) => {
      const [head] = cell?.blocks ?? [];
      if (head?.t === 'paragraph') head.runs = [{ r: 'text', text: `${r}${c}` }];
    });
  });
  return doc([t]);
}

/** Every place of the grid is covered by exactly one cell. */
function checkGrid(t: Table) {
  const rows = t.rows ?? [];
  const covered = rows.map((row) => row.map(() => 0));
  rows.forEach((row, r) => {
    expect(row.length).toBe(t.columns.length);
    row.forEach((cell, c) => {
      if (!cell) return;
      for (let y = r; y < r + (cell.rowspan ?? 1); y++) {
        for (let x = c; x < c + (cell.colspan ?? 1); x++) {
          expect(covered[y]?.[x]).toBe(0);
          (covered[y] as number[])[x] = 1;
        }
      }
    });
  });
  for (const row of covered) for (const place of row) expect(place).toBe(1);
}

describe('table commands', () => {
  test('a new table is valid, with empty cells', () => {
    const template = doc([newTable('t', 2, 3)]);
    expect(validateTemplate(template).ok).toBe(true);
    expect(grid(template)).toEqual([
      ['_', '_', '_'],
      ['_', '_', '_'],
    ]);
    expect(code(() => newTable('t', 0, 2))).toBe('command.invalid_value');
  });

  test('inserts and deletes rows and columns', () => {
    const start = sample();
    const below = insertTableRow(start, { table: 't', at: 1, idPrefix: 'n' });
    expect(grid(below)).toEqual([
      ['00', '01', '02'],
      ['_', '_', '_'],
      ['10', '11', '12'],
      ['20', '21', '22'],
    ]);
    // A row before the header row is a header row too.
    expect(table(insertTableRow(start, { table: 't', at: 0, idPrefix: 'n' })).headerRows).toBe(2);
    expect(table(below).headerRows).toBeUndefined();
    const left = insertTableColumn(start, { table: 't', at: 0, idPrefix: 'n' });
    expect(grid(left)[0]).toEqual(['_', '00', '01', '02']);
    expect(grid(deleteTableRow(start, { table: 't', row: 1 }))).toEqual([
      ['00', '01', '02'],
      ['20', '21', '22'],
    ]);
    expect(grid(deleteTableColumn(start, { table: 't', col: 2 }))[2]).toEqual(['20', '21']);
    expect(start).toEqual(sample());
    const single = doc([newTable('t', 1, 1)]);
    expect(code(() => deleteTableRow(single, { table: 't', row: 0 }))).toBe(
      'command.invalid_position',
    );
    expect(code(() => deleteTableColumn(single, { table: 't', col: 0 }))).toBe(
      'command.invalid_position',
    );
  });

  test('a new column shares its neighbour’s fixed width', () => {
    const fixed = setTableColumnWidths(sample(), { table: 't', widths: [100, '30%', undefined] });
    const one = insertTableColumn(fixed, { table: 't', at: 0, idPrefix: 'n' });
    expect(table(one).columns.map((column) => column.width)).toEqual([50, 50, '30%', undefined]);
    const two = insertTableColumn(fixed, { table: 't', at: 1, idPrefix: 'n' });
    expect(table(two).columns.map((column) => column.width)).toEqual([
      100,
      '15%',
      '15%',
      undefined,
    ]);
  });

  test('merges keep every content and split restores single cells', () => {
    const merged = mergeTableCells(sample(), {
      table: 't',
      from: { row: 1, col: 1 },
      to: { row: 2, col: 0 },
    });
    expect(grid(merged)).toEqual([
      ['00', '01', '02'],
      ['10|11|20|21', '.', '12'],
      ['.', '.', '22'],
    ]);
    checkGrid(table(merged));
    expect(tableCellAt(table(merged), 2, 1)).toMatchObject({ row: 1, col: 0, rows: 2, cols: 2 });
    // A range that cuts through the merge grows to take it whole.
    expect(
      expandCellRange(table(merged), { from: { row: 2, col: 1 }, to: { row: 2, col: 2 } }),
    ).toEqual({
      from: { row: 1, col: 0 },
      to: { row: 2, col: 2 },
    });
    const split = splitTableCell(merged, { table: 't', row: 2, col: 1, idPrefix: 'n' });
    expect(grid(split)).toEqual([
      ['00', '01', '02'],
      ['10|11|20|21', '_', '12'],
      ['_', '_', '22'],
    ]);
    expect(validateTemplate(split).ok).toBe(true);
  });

  test('rows and columns through a merge grow and shrink it', () => {
    const merged = mergeTableCells(sample(), {
      table: 't',
      from: { row: 0, col: 0 },
      to: { row: 1, col: 1 },
    });
    const taller = insertTableRow(merged, { table: 't', at: 1, idPrefix: 'n' });
    expect(tableCellAt(table(taller), 0, 0)).toMatchObject({ rows: 3, cols: 2 });
    expect(grid(taller)[1]).toEqual(['.', '.', '_']);
    const wider = insertTableColumn(merged, { table: 't', at: 1, idPrefix: 'n' });
    expect(tableCellAt(table(wider), 0, 0)).toMatchObject({ rows: 2, cols: 3 });
    // Deleting the merge's first row moves it down with its content.
    const down = deleteTableRow(merged, { table: 't', row: 0 });
    expect(grid(down)[0]).toEqual(['00|01|10|11', '.', '12']);
    expect(tableCellAt(table(down), 0, 0)).toMatchObject({ rows: 1, cols: 2 });
    checkGrid(table(down));
  });

  test('clears cells, keeping their first paragraph IDs', () => {
    const cleared = clearTableCells(sample(), {
      table: 't',
      from: { row: 0, col: 0 },
      to: { row: 1, col: 1 },
      idPrefix: 'n',
    });
    expect(grid(cleared)[0]).toEqual(['_', '_', '02']);
    expect(table(cleared).rows?.[0]?.[0]?.blocks[0]?.id).toBe('t-0');
  });

  test('finds the cell a block sits in', () => {
    expect(cellOfBlock(sample(), 't-5')).toEqual({ table: 't', row: 1, col: 2 });
    expect(cellOfBlock(sample(), 't')).toBeUndefined();
  });

  test('refuses bound tables and other blocks', () => {
    const bound = doc([{ id: 't', t: 'table', binding: 'items', columns: [{ path: 'name' }] }]);
    expect(code(() => insertTableRow(bound, { table: 't', at: 0, idPrefix: 'n' }))).toBe(
      'command.invalid_position',
    );
    expect(code(() => insertTableRow(sample(), { table: 't-0', at: 0, idPrefix: 'n' }))).toBe(
      'command.invalid_position',
    );
  });

  test('any series of edits keeps a whole, valid grid', () => {
    const op = fc.oneof(
      fc.record({ kind: fc.constant('row'), at: fc.nat(6) }),
      fc.record({ kind: fc.constant('col'), at: fc.nat(6) }),
      fc.record({ kind: fc.constant('delRow'), at: fc.nat(6) }),
      fc.record({ kind: fc.constant('delCol'), at: fc.nat(6) }),
      fc.record({
        kind: fc.constant('merge'),
        a: fc.nat(6),
        b: fc.nat(6),
        c: fc.nat(6),
        d: fc.nat(6),
      }),
      fc.record({ kind: fc.constant('split'), a: fc.nat(6), b: fc.nat(6) }),
    );
    fc.assert(
      fc.property(fc.array(op, { maxLength: 12 }), (ops) => {
        let template = sample();
        ops.forEach((step, i) => {
          const t = table(template);
          const rows = t.rows?.length ?? 0;
          const cols = t.columns.length;
          const idPrefix = `n${i}`;
          const r = (n: number) => n % rows;
          const c = (n: number) => n % cols;
          if (step.kind === 'row') {
            template = insertTableRow(template, { table: 't', at: step.at % (rows + 1), idPrefix });
          } else if (step.kind === 'col') {
            template = insertTableColumn(template, {
              table: 't',
              at: step.at % (cols + 1),
              idPrefix,
            });
          } else if (step.kind === 'delRow' && rows > 1) {
            template = deleteTableRow(template, { table: 't', row: r(step.at) });
          } else if (step.kind === 'delCol' && cols > 1) {
            template = deleteTableColumn(template, { table: 't', col: c(step.at) });
          } else if (step.kind === 'merge') {
            template = mergeTableCells(template, {
              table: 't',
              from: { row: r(step.a), col: c(step.b) },
              to: { row: r(step.c), col: c(step.d) },
            });
          } else if (step.kind === 'split') {
            template = splitTableCell(template, {
              table: 't',
              row: r(step.a),
              col: c(step.b),
              idPrefix,
            });
          }
          checkGrid(table(template));
        });
        expect(validateTemplate(template).ok).toBe(true);
      }),
      { numRuns: 300 },
    );
  });
});

describe('cell format and row heights', () => {
  const solid = (color: string) => ({ kind: 'solid' as const, color });
  test('sets and unsets the look of a range, grown to whole merges, keeping content', () => {
    let t = doc([newTable('t', 3, 3)]);
    t = mergeTableCells(t, { table: 't', from: { row: 1, col: 1 }, to: { row: 2, col: 2 } });
    t = setTableCellFormat(t, {
      table: 't',
      from: { row: 0, col: 1 },
      to: { row: 1, col: 1 },
      set: { align: 'end', valign: 'middle', background: solid('#ffeeaa') },
    });
    const rows = table(t).rows ?? [];
    expect(rows[0]?.[1]).toMatchObject({ align: 'end', valign: 'middle' });
    expect(rows[1]?.[1]).toMatchObject({ align: 'end', rowspan: 2, colspan: 2 });
    expect(rows[0]?.[0]).not.toHaveProperty('align');
    expect(rows[2]?.[2]).toBeNull();
    expect(validateTemplate(t).ok).toBe(true);
    t = setTableCellFormat(t, {
      table: 't',
      from: { row: 0, col: 0 },
      to: { row: 2, col: 2 },
      unset: ['background', 'align'],
    });
    expect(table(t).rows?.[0]?.[1]).toEqual(
      expect.not.objectContaining({ background: expect.anything() }),
    );
    expect(table(t).rows?.[0]?.[1]?.valign).toBe('middle');
  });

  test('row heights: auto drops the list, others fill it', () => {
    let t = doc([newTable('t', 3, 2)]);
    t = setTableRowHeights(t, { table: 't', from: 1, to: 2, height: { mode: 'exact', value: 30 } });
    expect(table(t).rowHeights).toEqual([
      { mode: 'auto' },
      { mode: 'exact', value: 30 },
      { mode: 'exact', value: 30 },
    ]);
    t = setTableRowHeights(t, { table: 't', from: 0, to: 2 });
    expect(table(t)).not.toHaveProperty('rowHeights');
    expect(() => setTableRowHeights(t, { table: 't', from: 2, to: 3 })).toThrow();
  });
});
