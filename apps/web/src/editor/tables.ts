// Tables in the text (docs/design/tables-lists.md, "Tables: editing"; milestone E4): the caret moves
// between cells with Tab, a text selection whose ends are in two cells of one table becomes a cell
// selection, and the table menu inserts, deletes, merges and splits rows, columns and cells. Each change
// is a pure command from @pageloom/core, one undo step.
import {
  type Block,
  clearTableCells,
  deleteTableColumn,
  deleteTableRow,
  expandCellRange,
  insertBlock,
  insertTableColumn,
  insertTableRow,
  mergeTableCells,
  newTable,
  removeBlock,
  setTableColumnWidths,
  splitTableCell,
  type TemplateDocument,
  tableCellAt,
  tableCells,
  updateBlock,
} from '@pageloom/core';
import type { PageBox } from '../engine/protocol';
import { newId } from './catalog';
import { type Pos, type TextSelection, useEditor } from './store';
import { cellPlace } from './template-index';
import { TEXT_TYPES } from './text-view';
import { blockOf, collapsed, runsOf } from './typing';

export type TableBlock = Extract<Block, { t: 'table' }>;

export interface CellPlace {
  table: string;
  row: number;
  col: number;
}

/** A rectangle of cells, grown to whole merges. */
export interface CellRange {
  table: string;
  from: { row: number; col: number };
  to: { row: number; col: number };
}

/** Narrowest column a drag leaves, in points. */
export const MIN_COLUMN = 18;

export function tableOf(template: TemplateDocument, id: string): TableBlock | undefined {
  const block = blockOf(template, id);
  return block?.t === 'table' && block.rows && block.binding === undefined
    ? (block as TableBlock)
    : undefined;
}

/** The static table cell a text block is in, if any. */
export function cellAt(template: TemplateDocument, block: string): CellPlace | undefined {
  const place = cellPlace(template, block);
  if (!place || !tableOf(template, place.table)) return undefined;
  const owner = tableCellAt(tableOf(template, place.table) as TableBlock, place.row, place.col);
  return owner ? { table: place.table, row: owner.row, col: owner.col } : undefined;
}

/** The cell range a text selection stands for: its ends are in two cells of the same table. */
export function cellRange(
  template: TemplateDocument,
  text: TextSelection | null,
): CellRange | null {
  if (!text || collapsed(text)) return null;
  const a = cellAt(template, text.anchor.block);
  const f = cellAt(template, text.focus.block);
  if (!a || !f || a.table !== f.table || (a.row === f.row && a.col === f.col)) return null;
  const table = tableOf(template, a.table) as TableBlock;
  const range = expandCellRange(table, {
    from: { row: a.row, col: a.col },
    to: { row: f.row, col: f.col },
  });
  return { table: a.table, ...range };
}

/** The text blocks of a cell, in order. */
export function cellTextBlocks(table: TableBlock, row: number, col: number): string[] {
  const cell = table.rows?.[row]?.[col];
  return (cell?.blocks ?? []).filter((block) => TEXT_TYPES.has(block.t)).map((block) => block.id);
}

/** The text blocks of every cell in a range, in reading order. */
export function rangeBlocks(template: TemplateDocument, range: CellRange): string[] {
  const table = tableOf(template, range.table);
  if (!table) return [];
  return tableCells(table)
    .cells.filter(
      (cell) =>
        cell.row >= range.from.row &&
        cell.row <= range.to.row &&
        cell.col >= range.from.col &&
        cell.col <= range.to.col,
    )
    .flatMap((cell) => cellTextBlocks(table, cell.row, cell.col));
}

/** The cell selection the editor has, if any. */
export function currentCellRange(): CellRange | null {
  const { template, text } = useEditor.getState();
  return template ? cellRange(template, text) : null;
}

const modelLength = (template: TemplateDocument, id: string) =>
  (runsOf(template, id) ?? []).reduce((n, run) => n + (run.r === 'text' ? run.text.length : 1), 0);

/** Applies a change as one undo step and puts the caret where `caret` says once it has run. */
function apply(change: (t: TemplateDocument) => TemplateDocument, caret?: () => Pos | null) {
  const state = useEditor.getState();
  const keep = state.text;
  if (!state.run(change)) return false;
  const pos = caret?.();
  if (pos) useEditor.getState().setText({ anchor: pos, focus: pos }, false, true);
  else if (keep) {
    const now = useEditor.getState().template;
    if (now && runsOf(now, keep.focus.block)) useEditor.getState().setText(keep, false, true);
  }
  return true;
}

/** The caret at the start (or end) of a cell's first (or last) text block. */
function caretInCell(table: string, row: number, col: number, end = false): Pos | null {
  const template = useEditor.getState().template;
  const found = template && tableOf(template, table);
  if (!found || !template) return null;
  const owner = tableCellAt(found, row, col);
  if (!owner) return null;
  const blocks = cellTextBlocks(found, owner.row, owner.col);
  const block = end ? blocks.at(-1) : blocks[0];
  if (!block) return null;
  return { block, offset: end ? modelLength(template, block) : 0 };
}

/**
 * Tab and Shift+Tab in a table: next or previous cell, with the next cell's text selected as word
 * processors do. Tab in the last cell adds a row. True if the caret was in a table.
 */
export function tabInTable(back: boolean): boolean {
  const { template, text } = useEditor.getState();
  if (!template || !text) return false;
  const place = cellAt(template, text.focus.block);
  if (!place) return false;
  const table = tableOf(template, place.table) as TableBlock;
  const { cells } = tableCells(table);
  const at = cells.findIndex((cell) => cell.row === place.row && cell.col === place.col);
  const next = cells[at + (back ? -1 : 1)];
  if (next) {
    const start = caretInCell(place.table, next.row, next.col);
    const end = caretInCell(place.table, next.row, next.col, true);
    if (start && end) useEditor.getState().setText({ anchor: start, focus: end });
    return true;
  }
  if (back) return true;
  const rows = table.rows?.length ?? 0;
  const prefix = newId(template);
  apply(
    (t) => insertTableRow(t, { table: place.table, at: rows, idPrefix: prefix }),
    () => caretInCell(place.table, rows, 0),
  );
  return true;
}

const isBlank = (template: TemplateDocument, id: string) =>
  (runsOf(template, id) ?? []).every((run) => run.r === 'text' && run.text === '');

/**
 * A new block at the caret: before an empty paragraph, which stays for the text after it; otherwise
 * after the caret's paragraph, with a new empty paragraph after the block. `create` gets a fresh ID.
 */
export function insertBlockAtCaret(
  create: (id: string) => Block,
  caret?: (id: string) => Pos | null,
): string | null {
  const { template, text } = useEditor.getState();
  if (!template || !text) return null;
  const id = newId(template);
  const at = text.focus.block;
  const before = isBlank(template, at);
  const done = apply(
    (t) => {
      const block = create(id);
      if (before) return insertBlock(t, { block, at: { before: at } });
      const next = insertBlock(t, { block, at: { after: at } });
      return insertBlock(next, {
        block: { id: newId(next), t: 'paragraph', runs: [] },
        at: { after: id },
      });
    },
    caret ? () => caret(id) : undefined,
  );
  return done ? id : null;
}

/** A new table at the caret, with the caret in its first cell. */
export function insertTableAtCaret(rows: number, cols: number) {
  insertBlockAtCaret(
    (id) => newTable(id, rows, cols),
    (id) => caretInCell(id, 0, 0),
  );
}

export type TableAction =
  | 'rowAbove'
  | 'rowBelow'
  | 'colLeft'
  | 'colRight'
  | 'deleteRow'
  | 'deleteCol'
  | 'deleteTable'
  | 'merge'
  | 'split'
  | 'headerRow'
  | 'repeatHeader';

/** The table the caret or cell selection is in, with the cell (or range) concerned. */
export function tableContext(): {
  table: TableBlock;
  place: CellPlace;
  range: CellRange | null;
} | null {
  const { template, text } = useEditor.getState();
  if (!template || !text) return null;
  const range = cellRange(template, text);
  const place = range
    ? { table: range.table, row: range.from.row, col: range.from.col }
    : cellAt(template, text.focus.block);
  if (!place) return null;
  const table = tableOf(template, place.table);
  return table ? { table, place, range } : null;
}

/** Whether an action can run where the caret is. */
export function canRun(action: TableAction): boolean {
  const context = tableContext();
  if (!context) return false;
  const { table, place, range } = context;
  const { rows, cols } = tableCells(table);
  switch (action) {
    case 'merge':
      return range !== null;
    case 'split': {
      const owner = tableCellAt(table, place.row, place.col);
      return !range && !!owner && (owner.rows > 1 || owner.cols > 1);
    }
    case 'deleteRow':
      return rows > 1;
    case 'deleteCol':
      return cols > 1;
    default:
      return true;
  }
}

/** Runs a table menu action at the caret. */
export function tableAction(action: TableAction): boolean {
  const { template } = useEditor.getState();
  const context = tableContext();
  if (!template || !context || !canRun(action)) return false;
  const { table, place, range } = context;
  const id = table.id;
  const owner = tableCellAt(table, place.row, place.col);
  if (!owner) return false;
  const prefix = newId(template);
  const top = range?.from.row ?? owner.row;
  const bottom = range?.to.row ?? owner.row + owner.rows - 1;
  const left = range?.from.col ?? owner.col;
  const right = range?.to.col ?? owner.col + owner.cols - 1;
  switch (action) {
    case 'rowAbove':
      return apply(
        (t) => insertTableRow(t, { table: id, at: top, idPrefix: prefix }),
        () => caretInCell(id, top, left),
      );
    case 'rowBelow':
      return apply(
        (t) => insertTableRow(t, { table: id, at: bottom + 1, idPrefix: prefix }),
        () => caretInCell(id, bottom + 1, left),
      );
    case 'colLeft':
      return apply(
        (t) => insertTableColumn(t, { table: id, at: left, idPrefix: prefix }),
        () => caretInCell(id, top, left),
      );
    case 'colRight':
      return apply(
        (t) => insertTableColumn(t, { table: id, at: right + 1, idPrefix: prefix }),
        () => caretInCell(id, top, right + 1),
      );
    case 'deleteRow': {
      // Every row the cell or range covers goes, while one row remains.
      const count = Math.min(bottom - top + 1, (table.rows?.length ?? 1) - 1);
      return apply(
        (t) => {
          let next = t;
          for (let i = 0; i < count; i++) next = deleteTableRow(next, { table: id, row: top });
          return next;
        },
        () => {
          const rows = tableOf(useEditor.getState().template as TemplateDocument, id)?.rows;
          return caretInCell(id, Math.min(top, (rows?.length ?? 1) - 1), left);
        },
      );
    }
    case 'deleteCol': {
      const count = Math.min(right - left + 1, table.columns.length - 1);
      return apply(
        (t) => {
          let next = t;
          for (let i = 0; i < count; i++) next = deleteTableColumn(next, { table: id, col: left });
          return next;
        },
        () => {
          const now = tableOf(useEditor.getState().template as TemplateDocument, id);
          return caretInCell(id, top, Math.min(left, (now?.columns.length ?? 1) - 1));
        },
      );
    }
    case 'deleteTable': {
      useEditor.getState().setText(null);
      return apply((t) => removeBlock(t, { id }));
    }
    case 'merge':
      if (!range) return false;
      return apply(
        (t) => mergeTableCells(t, { table: id, from: range.from, to: range.to }),
        () => caretInCell(id, range.from.row, range.from.col, true),
      );
    case 'split':
      return apply((t) =>
        splitTableCell(t, { table: id, row: owner.row, col: owner.col, idPrefix: prefix }),
      );
    case 'headerRow': {
      const headers = table.headerRows ?? 1;
      return apply((t) => updateBlock(t, { id, set: { headerRows: headers > 0 ? 0 : 1 } }));
    }
    case 'repeatHeader':
      return apply((t) =>
        table.repeatHeaderRows === false
          ? updateBlock(t, { id, unset: ['repeatHeaderRows'] })
          : updateBlock(t, { id, set: { repeatHeaderRows: false } }),
      );
  }
}

/** Delete or Backspace on a cell selection: the cells are emptied, and the caret goes to the first. */
export function clearCellRange(range: CellRange) {
  const template = useEditor.getState().template;
  if (!template) return;
  const prefix = newId(template);
  apply(
    (t) =>
      clearTableCells(t, { table: range.table, from: range.from, to: range.to, idPrefix: prefix }),
    () => caretInCell(range.table, range.from.row, range.from.col),
  );
}

/** A cell box of the layout: `${table}.r${row}c${col}` (the table plugin's box IDs). */
export function cellBoxPlace(box: PageBox): CellPlace | null {
  const match = /^(.*)\.r(\d+)c(\d+)$/.exec(box.id);
  if (!match) return null;
  return { table: match[1] as string, row: Number(match[2]), col: Number(match[3]) };
}

/** The boxes of a table's cells on a page, with their places, in points from the page corner. */
export function cellBoxes(boxes: readonly PageBox[], table: string) {
  const out: { box: PageBox; place: CellPlace }[] = [];
  for (const box of boxes) {
    if (!box.id.startsWith(`${table}.r`)) continue;
    const place = cellBoxPlace(box);
    if (place && place.table === table) out.push({ box, place });
  }
  return out;
}

/**
 * Column edges of a table on a page, from its cell boxes: `edges[c]` is the left of column c and
 * `edges[cols]` the right of the last. Undefined where no unmerged cell shows an edge on this page.
 */
export function columnEdges(table: TableBlock, boxes: readonly PageBox[]): (number | undefined)[] {
  const cols = table.columns.length;
  const edges: (number | undefined)[] = Array.from({ length: cols + 1 }, () => undefined);
  for (const { box, place } of cellBoxes(boxes, table.id)) {
    const owner = tableCellAt(table, place.row, place.col);
    if (!owner) continue;
    edges[owner.col] ??= box.x;
    edges[owner.col + owner.cols] ??= box.x + box.width;
  }
  return edges;
}

/** Column widths in points after dragging edge `edge` (between columns edge-1 and edge) by `dx`. */
export function resizedWidths(
  edges: readonly (number | undefined)[],
  edge: number,
  dx: number,
): number[] | null {
  if (edges.some((x) => x === undefined)) return null;
  const xs = edges as number[];
  const widths = xs.slice(1).map((x, i) => x - (xs[i] as number));
  const left = edge - 1;
  const right = edge;
  if (left < 0 || right >= widths.length) return null;
  const pair = (widths[left] as number) + (widths[right] as number);
  const own = Math.min(pair - MIN_COLUMN, Math.max(MIN_COLUMN, (widths[left] as number) + dx));
  widths[left] = own;
  widths[right] = pair - own;
  return widths.map((width) => Math.round(width * 100) / 100);
}

/** Sets a table's column widths in points (one undo step). */
export function setColumnWidths(table: string, widths: readonly number[]) {
  apply((t) => setTableColumnWidths(t, { table, widths }));
}
