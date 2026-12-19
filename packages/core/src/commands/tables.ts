// Table editing commands for the rich text editor (docs/design/tables-lists.md, "Tables: editing";
// milestone E4). A static table's rows are a full grid: a merged cell sits at its top-left corner with
// `colspan`/`rowspan`, and the places it covers are `null`. Each command works on the cells as placed
// rectangles and builds the grid again, so spans stay right however rows and columns move. New cells get
// one empty paragraph each, with IDs `${idPrefix}-${n}`: the caller passes a prefix no block uses yet.
// Each is pure: it returns a new template and leaves its input as it was.
import type {
  Block,
  Column,
  RowHeight,
  TableCell,
  TableProps,
  TemplateDocument,
  Width,
} from '../model/types';
import { validateTemplate } from '../model/validate';
import { CommandError } from './error';
import { findBlock, getAt, survey, updateAt } from './locate';

type TableBlock = Extract<Block, { t: 'table' }>;

/** A cell as a rectangle of the grid. */
export type PlacedCell = {
  row: number;
  col: number;
  rows: number;
  cols: number;
  cell: TableCell;
};

const valid = (template: TemplateDocument): TemplateDocument => {
  const result = validateTemplate(template);
  if (!result.ok) throw new CommandError('command.invalid_value', { errors: result.errors });
  return template;
};

/** The cells of a static table, in reading order, with the size of the grid. */
export function tableCells(table: TableProps): {
  cells: PlacedCell[];
  rows: number;
  cols: number;
} {
  const rows = table.rows ?? [];
  const cells: PlacedCell[] = [];
  rows.forEach((row, r) => {
    row.forEach((cell, c) => {
      if (cell) {
        cells.push({ row: r, col: c, rows: cell.rowspan ?? 1, cols: cell.colspan ?? 1, cell });
      }
    });
  });
  return { cells, rows: rows.length, cols: table.columns.length };
}

/** The cell that covers a place of the grid, or undefined outside it. */
export function tableCellAt(table: TableProps, row: number, col: number): PlacedCell | undefined {
  return tableCells(table).cells.find(
    (placed) =>
      row >= placed.row &&
      row < placed.row + placed.rows &&
      col >= placed.col &&
      col < placed.col + placed.cols,
  );
}

const emptyCell = (id: string): TableCell => ({ blocks: [{ id, t: 'paragraph', runs: [] }] });

/** The grid again from placed cells; a place no cell covers gets a new empty cell. */
function build(
  placed: readonly PlacedCell[],
  rows: number,
  cols: number,
  idPrefix: string | undefined,
): (TableCell | null)[][] {
  const grid: (TableCell | null | undefined)[][] = Array.from({ length: rows }, () =>
    Array.from({ length: cols }, () => undefined),
  );
  for (const { row, col, rows: tall, cols: wide, cell } of placed) {
    const { rowspan: _r, colspan: _c, ...rest } = cell;
    const own: TableCell = {
      ...rest,
      ...(wide > 1 && { colspan: wide }),
      ...(tall > 1 && { rowspan: tall }),
    };
    for (let r = row; r < row + tall; r++) {
      for (let c = col; c < col + wide; c++) {
        const line = grid[r];
        if (line) line[c] = r === row && c === col ? own : null;
      }
    }
  }
  let next = 0;
  return grid.map((line) =>
    line.map((cell) => {
      if (cell !== undefined) return cell;
      if (idPrefix === undefined) throw new CommandError('command.invalid_value', { idPrefix });
      return emptyCell(`${idPrefix}-${next++}`);
    }),
  );
}

function staticTable(template: TemplateDocument, id: string) {
  const { trail } = findBlock(survey(template), id);
  const table = getAt(template, trail) as Block;
  if (table.t !== 'table' || table.binding !== undefined || !table.rows) {
    throw new CommandError('command.invalid_position', { id });
  }
  return { trail, table: table as TableBlock };
}

function change(
  template: TemplateDocument,
  id: string,
  edit: (table: TableBlock) => TableBlock,
): TemplateDocument {
  const { trail, table } = staticTable(template, id);
  return valid(updateAt(template, trail, () => edit(table)));
}

const outside = (id: string, value: unknown) =>
  new CommandError('command.invalid_position', { id, at: value });

export type InsertTableRowArgs = { table: string; at: number; idPrefix: string };

/**
 * A row of empty cells before row `at` (the row count adds one at the end). A merge that runs across
 * the place grows by the row. A row inserted among the header rows is a header row too.
 */
export function insertTableRow(
  template: TemplateDocument,
  args: InsertTableRowArgs,
): TemplateDocument {
  const { at, idPrefix } = args;
  return change(template, args.table, (table) => {
    const { cells, rows, cols } = tableCells(table);
    if (!Number.isInteger(at) || at < 0 || at > rows) throw outside(args.table, at);
    const placed = cells.map((cell) =>
      cell.row >= at
        ? { ...cell, row: cell.row + 1 }
        : cell.row + cell.rows > at
          ? { ...cell, rows: cell.rows + 1 }
          : cell,
    );
    const headers = table.headerRows ?? 1;
    const next: TableBlock = { ...table, rows: build(placed, rows + 1, cols, idPrefix) };
    if (at < headers) next.headerRows = Math.min(3, headers + 1);
    if (table.rowHeights) {
      next.rowHeights = [
        ...table.rowHeights.slice(0, at),
        { mode: 'auto' },
        ...table.rowHeights.slice(at),
      ];
    }
    return next;
  });
}

export type InsertTableColumnArgs = { table: string; at: number; idPrefix: string };

/** A column's width beside a new one: a fixed or percentage width is shared with the new column. */
function shareWidth(width: Width | undefined): [Width | undefined, Width | undefined] {
  if (typeof width === 'number') return [width / 2, width / 2];
  if (typeof width === 'string' && width.endsWith('%')) {
    const half = `${Number.parseFloat(width) / 2}%` as Width;
    return [half, half];
  }
  return [width, width];
}

/** A column of empty cells before column `at`. A merge that runs across the place grows by it. */
export function insertTableColumn(
  template: TemplateDocument,
  args: InsertTableColumnArgs,
): TemplateDocument {
  const { at, idPrefix } = args;
  return change(template, args.table, (table) => {
    const { cells, rows, cols } = tableCells(table);
    if (!Number.isInteger(at) || at < 0 || at > cols) throw outside(args.table, at);
    const placed = cells.map((cell) =>
      cell.col >= at
        ? { ...cell, col: cell.col + 1 }
        : cell.col + cell.cols > at
          ? { ...cell, cols: cell.cols + 1 }
          : cell,
    );
    // The new column takes half of its neighbour's width, so the table keeps its width.
    const beside = Math.min(at, cols - 1);
    const columns = [...table.columns];
    const [kept, given] = shareWidth(columns[beside]?.width);
    if (columns[beside] && kept !== undefined)
      columns[beside] = { ...columns[beside], width: kept };
    const added: Column = given === undefined ? {} : { width: given };
    columns.splice(at, 0, added);
    return { ...table, columns, rows: build(placed, rows, cols + 1, idPrefix) };
  });
}

export type DeleteTableRowArgs = { table: string; row: number };

/**
 * Removes a row. A merge that starts in it moves down to the next row, keeping its content; one that
 * runs across it shrinks. The last row of a table cannot go (remove the table instead).
 */
export function deleteTableRow(
  template: TemplateDocument,
  args: DeleteTableRowArgs,
): TemplateDocument {
  const { row } = args;
  return change(template, args.table, (table) => {
    const { cells, rows, cols } = tableCells(table);
    if (!Number.isInteger(row) || row < 0 || row >= rows || rows === 1) {
      throw outside(args.table, row);
    }
    const placed = cells.flatMap((cell): PlacedCell[] => {
      if (cell.row > row) return [{ ...cell, row: cell.row - 1 }];
      if (cell.row + cell.rows <= row) return [cell];
      // The cell takes in the row: it shrinks, or goes with it.
      return cell.rows > 1 ? [{ ...cell, rows: cell.rows - 1 }] : [];
    });
    const headers = table.headerRows ?? 1;
    const next: TableBlock = { ...table, rows: build(placed, rows - 1, cols, undefined) };
    if (row < headers) next.headerRows = headers - 1;
    if (table.rowHeights) next.rowHeights = table.rowHeights.filter((_, r) => r !== row);
    return next;
  });
}

export type DeleteTableColumnArgs = { table: string; col: number };

/** Removes a column; merges across it shrink. The last column cannot go. */
export function deleteTableColumn(
  template: TemplateDocument,
  args: DeleteTableColumnArgs,
): TemplateDocument {
  const { col } = args;
  return change(template, args.table, (table) => {
    const { cells, rows, cols } = tableCells(table);
    if (!Number.isInteger(col) || col < 0 || col >= cols || cols === 1) {
      throw outside(args.table, col);
    }
    const placed = cells.flatMap((cell): PlacedCell[] => {
      if (cell.col > col) return [{ ...cell, col: cell.col - 1 }];
      if (cell.col + cell.cols <= col) return [cell];
      return cell.cols > 1 ? [{ ...cell, cols: cell.cols - 1 }] : [];
    });
    const columns = table.columns.filter((_, c) => c !== col);
    return { ...table, columns, rows: build(placed, rows, cols - 1, undefined) };
  });
}

export type CellRange = { from: { row: number; col: number }; to: { row: number; col: number } };

/**
 * The rectangle two corners span, grown until no merged cell is cut by its edge (tables-lists.md:
 * "selections cutting through a merge expand to include it").
 */
export function expandCellRange(table: TableProps, range: CellRange): CellRange {
  const { cells } = tableCells(table);
  let top = Math.min(range.from.row, range.to.row);
  let bottom = Math.max(range.from.row, range.to.row);
  let left = Math.min(range.from.col, range.to.col);
  let right = Math.max(range.from.col, range.to.col);
  for (let grew = true; grew; ) {
    grew = false;
    for (const cell of cells) {
      const meets =
        cell.row <= bottom &&
        cell.row + cell.rows - 1 >= top &&
        cell.col <= right &&
        cell.col + cell.cols - 1 >= left;
      if (!meets) continue;
      const next = {
        top: Math.min(top, cell.row),
        bottom: Math.max(bottom, cell.row + cell.rows - 1),
        left: Math.min(left, cell.col),
        right: Math.max(right, cell.col + cell.cols - 1),
      };
      if (
        next.top !== top ||
        next.bottom !== bottom ||
        next.left !== left ||
        next.right !== right
      ) {
        ({ top, bottom, left, right } = next);
        grew = true;
      }
    }
  }
  return { from: { row: top, col: left }, to: { row: bottom, col: right } };
}

/** A paragraph or heading with no text, which a merge leaves out. */
const blank = (block: Block) =>
  (block.t === 'paragraph' || block.t === 'heading') &&
  block.runs.every((run) => run.r === 'text' && run.text === '');

export type MergeTableCellsArgs = { table: string } & CellRange;

/**
 * Merges the cells of a range (grown to whole merges) into its top-left cell, which keeps the
 * contents of all of them in reading order; empty paragraphs are left out, keeping at least one.
 */
export function mergeTableCells(
  template: TemplateDocument,
  args: MergeTableCellsArgs,
): TemplateDocument {
  return change(template, args.table, (table) => {
    const { cells, rows, cols } = tableCells(table);
    const inside = (n: number, most: number) => Number.isInteger(n) && n >= 0 && n < most;
    for (const corner of [args.from, args.to]) {
      if (!inside(corner.row, rows) || !inside(corner.col, cols)) throw outside(args.table, corner);
    }
    const { from, to } = expandCellRange(table, args);
    const within = (cell: PlacedCell) =>
      cell.row >= from.row && cell.row <= to.row && cell.col >= from.col && cell.col <= to.col;
    const merged = cells.filter(within);
    if (merged.length < 2) return table;
    const [first] = merged as [PlacedCell];
    const all = merged.flatMap((cell) => cell.cell.blocks);
    const kept = all.filter((block) => !blank(block));
    const blocks = kept.length > 0 ? kept : first.cell.blocks.slice(0, 1);
    const placed = [
      ...cells.filter((cell) => !within(cell)),
      {
        row: from.row,
        col: from.col,
        rows: to.row - from.row + 1,
        cols: to.col - from.col + 1,
        cell: { ...first.cell, blocks },
      },
    ];
    return { ...table, rows: build(placed, rows, cols, undefined) };
  });
}

export type SplitTableCellArgs = { table: string; row: number; col: number; idPrefix: string };

/** Splits the merged cell at a place back into single cells; its content stays in the first. */
export function splitTableCell(
  template: TemplateDocument,
  args: SplitTableCellArgs,
): TemplateDocument {
  return change(template, args.table, (table) => {
    const { cells, rows, cols } = tableCells(table);
    const target = tableCellAt(table, args.row, args.col);
    if (!target) throw outside(args.table, { row: args.row, col: args.col });
    if (target.rows === 1 && target.cols === 1) return table;
    const placed = cells.map((cell) =>
      cell.row === target.row && cell.col === target.col ? { ...cell, rows: 1, cols: 1 } : cell,
    );
    return { ...table, rows: build(placed, rows, cols, args.idPrefix) };
  });
}

export type SetTableColumnWidthsArgs = { table: string; widths: readonly (Width | undefined)[] };

/** Sets the width of each column; `undefined` leaves the default (fill). */
export function setTableColumnWidths(
  template: TemplateDocument,
  args: SetTableColumnWidthsArgs,
): TemplateDocument {
  const { trail, table } = (() => {
    const { trail } = findBlock(survey(template), args.table);
    const table = getAt(template, trail) as Block;
    if (table.t !== 'table') throw new CommandError('command.invalid_position', { id: args.table });
    return { trail, table: table as TableBlock };
  })();
  if (args.widths.length !== table.columns.length) {
    throw new CommandError('command.invalid_value', { widths: args.widths.length });
  }
  const columns = table.columns.map((column, c) => {
    const { width: _, ...rest } = column;
    const width = args.widths[c];
    return width === undefined ? rest : { ...rest, width };
  });
  return valid(updateAt(template, trail, () => ({ ...table, columns })));
}

export type ClearTableCellsArgs = { table: string; idPrefix: string } & CellRange;

/** Empties the cells of a range (Delete on a cell selection): each keeps one empty paragraph. */
export function clearTableCells(
  template: TemplateDocument,
  args: ClearTableCellsArgs,
): TemplateDocument {
  return change(template, args.table, (table) => {
    const { from, to } = expandCellRange(table, args);
    const { cells, rows, cols } = tableCells(table);
    let n = 0;
    const placed = cells.map((cell) => {
      const within =
        cell.row >= from.row && cell.row <= to.row && cell.col >= from.col && cell.col <= to.col;
      if (!within) return cell;
      const [head] = cell.cell.blocks;
      // The first block's ID stays, now on an empty paragraph, so a caret in it stays put.
      const id = head?.id ?? `${args.idPrefix}-${n++}`;
      return {
        ...cell,
        cell: { ...cell.cell, blocks: [{ id, t: 'paragraph' as const, runs: [] }] },
      };
    });
    return { ...table, rows: build(placed, rows, cols, undefined) };
  });
}

/** Where a block sits in a static table: the innermost table cell holding it, if any. */
export function cellOfBlock(
  template: TemplateDocument,
  id: string,
): { table: string; row: number; col: number } | undefined {
  const found = survey(template).blocks.get(id);
  if (!found) return undefined;
  const { trail } = found;
  for (let i = trail.length - 1; i >= 3; i--) {
    if (trail[i] !== 'blocks' || trail[i - 3] !== 'rows') continue;
    const table = getAt(template, trail.slice(0, i - 3)) as Block | undefined;
    if (table?.t !== 'table') continue;
    return { table: table.id, row: trail[i - 2] as number, col: trail[i - 1] as number };
  }
  return undefined;
}

/** The most rows and columns the grid picker offers. */
export const TABLE_PICKER = { rows: 10, cols: 10 } as const;

/** A new table of empty cells with one header row, before a block. Cell paragraphs are `${id}-${n}`. */
export function newTable(id: string, rows: number, cols: number): TableBlock {
  if (!Number.isInteger(rows) || !Number.isInteger(cols) || rows < 1 || cols < 1) {
    throw new CommandError('command.invalid_value', { rows, cols });
  }
  let n = 0;
  return {
    id,
    t: 'table',
    columns: Array.from({ length: cols }, () => ({})),
    rows: Array.from({ length: rows }, () =>
      Array.from({ length: cols }, () => emptyCell(`${id}-${n++}`)),
    ),
  };
}

/** What `setTableCellFormat` sets on cells: their look, not their content or span. */
export type CellFormat = Pick<TableCell, 'align' | 'valign' | 'background' | 'borders'>;

export type SetTableCellFormatArgs = {
  table: string;
  /** Values to set on every cell of the range (grown to whole merges). */
  set?: CellFormat;
  /** Settings to remove, so that the table's defaults apply. */
  unset?: readonly (keyof CellFormat)[];
} & CellRange;

/** Sets the alignment, background or borders of the cells of a range. */
export function setTableCellFormat(
  template: TemplateDocument,
  args: SetTableCellFormatArgs,
): TemplateDocument {
  return change(template, args.table, (table) => {
    const { from, to } = expandCellRange(table, args);
    const { cells, rows, cols } = tableCells(table);
    const placed = cells.map((cell) => {
      const within =
        cell.row >= from.row && cell.row <= to.row && cell.col >= from.col && cell.col <= to.col;
      if (!within) return cell;
      const next = { ...cell.cell, ...args.set } as TableCell & Record<string, unknown>;
      for (const key of args.unset ?? []) delete next[key];
      return { ...cell, cell: next };
    });
    return { ...table, rows: build(placed, rows, cols, undefined) };
  });
}

export type SetTableRowHeightsArgs = {
  table: string;
  /** The first and last row, from 0. */
  from: number;
  to: number;
  /** `undefined` or `auto` leaves the rows' height to their content. */
  height?: RowHeight;
};

/** Sets how tall the rows of a range are: auto, at least a height, or exactly a height. */
export function setTableRowHeights(
  template: TemplateDocument,
  args: SetTableRowHeightsArgs,
): TemplateDocument {
  return change(template, args.table, (table) => {
    const { rows } = tableCells(table);
    if (args.from < 0 || args.to >= rows || args.from > args.to) {
      throw outside(args.table, { from: args.from, to: args.to });
    }
    const auto = { mode: 'auto' as const };
    const heights: RowHeight[] = Array.from(
      { length: rows },
      (_, r) => table.rowHeights?.[r] ?? auto,
    );
    for (let r = args.from; r <= args.to; r++) heights[r] = args.height ?? auto;
    const { rowHeights: _, ...rest } = table;
    return heights.every((h) => h.mode === 'auto') ? rest : { ...rest, rowHeights: heights };
  });
}
