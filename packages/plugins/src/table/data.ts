// The strings of a table: its header row, one row for each item of the bound list, and its footer row.
import type { BuiltInBlock, Run, Style } from '@pageloom/core';
import { renderError, type ValueReader } from '@pageloom/engine';

export type TableBlock = Extract<BuiltInBlock, { t: 'table' }>;

/** One header row, if the table asks for it and a column names a header. */
export const hasHeader = ({ headerRows = 1, columns }: TableBlock) =>
  headerRows > 0 && columns.some((column) => column.header !== undefined);

/** A footer row, unless the table asks for none, if a column has footer content. */
export const hasFooter = ({ footer = 'lastPage', columns }: TableBlock) =>
  footer !== 'none' && columns.some((column) => column.footer !== undefined);

/** The runs a column's `cell` may hold: they are read for each row (adr/0071). */
export const CELL_RUNS: ReadonlySet<Run['r']> = new Set(['text', 'field', 'break']);

export interface BodyRow {
  cells: Run[][];
  /** The styles of the `rowStyleWhen` rules that hold for the row, one over another. */
  style?: Style;
}

/** A cell's runs with the row's item read into them. */
function cellRuns(runs: readonly Run[], item: ValueReader, path: string): Run[] {
  return runs.map((run): Run => {
    if (run.r === 'text') return run;
    if (run.r === 'break') return { r: 'text', text: '\n' };
    if (run.r === 'field') {
      const text = item.text(run.path, run.format);
      return { r: 'text', text, ...(run.marks && { marks: run.marks }) };
    }
    throw renderError('render.unsupported', path, `"${run.r}" runs in a column's cell.`);
  });
}

/**
 * The body rows. A column's `path` is read from the item at that place in the list; its `cell` runs,
 * and the conditions of `rowStyleWhen`, are read by the item's own reader.
 */
export function bodyRows(block: TableBlock, values: ValueReader): BodyRow[] {
  const { binding = '', columns, rowStyleWhen = [] } = block;
  const own = columns.some((column) => column.cell !== undefined) || rowStyleWhen.length > 0;
  const items = own ? values.eachItem(binding) : undefined;
  return values.list(binding).map((_, i) => {
    const item = items?.[i];
    const cells = columns.map(({ path, cell, format }, column): Run[] => {
      if (cell !== undefined && item) {
        return cellRuns(cell, item, `${block.id}.columns[${column}].cell`);
      }
      if (path === undefined) return [];
      return [{ r: 'text', text: values.text(`${binding}.${i}.${path}`, format) }];
    });
    const held = rowStyleWhen.filter((rule, at) =>
      item?.condition(rule.when, `${block.id}.rowStyleWhen[${at}].when`),
    );
    if (held.length === 0) return { cells };
    return { cells, style: Object.assign({}, ...held.map((rule) => rule.style)) };
  });
}

/** The footer row's cells. */
export const footerCells = ({ columns }: TableBlock): Run[][] =>
  columns.map((column) => column.footer ?? []);
