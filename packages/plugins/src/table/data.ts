// The strings of a table: its header row, one row for each item of the bound list, and its footer row.
import { type BuiltInBlock, type Column, Decimal, type Run, type Style } from '@pageloom/core';
import { formatValue, renderError, type ValueReader } from '@pageloom/engine';

export type TableBlock = Extract<BuiltInBlock, { t: 'table' }>;

/** One header row, if the table asks for it and a column names a header. */
export const hasHeader = ({ headerRows = 1, columns }: TableBlock) =>
  headerRows > 0 && columns.some((column) => column.header !== undefined);

/** A footer row, unless the table asks for none, if a column has footer content. */
export const hasFooter = ({ footer = 'lastPage', columns }: TableBlock) =>
  footer !== 'none' && columns.some((column) => column.footer !== undefined);

/** The runs a column's `cell` may hold: they are read for each row (adr/0071). */
export const CELL_RUNS: ReadonlySet<Run['r']> = new Set(['text', 'field', 'break']);

/** The most columns `columnsFrom` adds, unless it sets another. */
export const MOST_COLUMNS = 12;

export interface BodyRow {
  /** A group's heading, one cell across the table, or its subtotal row (adr/0075). */
  group?: 'header' | 'subtotal';
  cells: Run[][];
  /** The styles of the `rowStyleWhen` rules that hold for the row, one over another. */
  style?: Style;
}

/** A cell's runs with the row's item read into them. */
export function cellRuns(runs: readonly Run[], item: ValueReader, path: string): Run[] {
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
 * The block with the columns `columnsFrom` adds, after the column with the path `insertAfter` or at
 * the end: one for each item of its list, headed by `header` read from the item. A field in `cell`
 * reads the row's item, with `$column` in its path as the column's place in the list (adr/0075).
 */
export function withColumns(block: TableBlock, values: ValueReader): TableBlock {
  const from = block.columnsFrom;
  if (!from || block.rows !== undefined) return block;
  const at = `${block.id}.columnsFrom`;
  const found = values.list(from.binding);
  const most = from.max ?? MOST_COLUMNS;
  if (found.length > most) {
    throw renderError('render.unsupported', at, `${found.length} columns, and at most ${most}.`);
  }
  const added = values.eachItem(from.binding).map((item, i): Column => {
    const cell = from.cell.map((run) =>
      run.r === 'field' ? { ...run, path: run.path.replaceAll('$column', String(i)) } : run,
    );
    return { width: 'auto', header: cellRuns(from.header, item, `${at}.header`), cell };
  });
  const after = block.columns.findIndex((column) => column.path === from.insertAfter);
  const place = after < 0 ? block.columns.length : after + 1;
  const columns = [...block.columns.slice(0, place), ...added, ...block.columns.slice(place)];
  return { ...block, columns };
}

/**
 * The body rows. A column's `path` is read from the item at that place in the list; its `cell` runs,
 * and the conditions of `rowStyleWhen`, are read by the item's own reader.
 */
export function bodyRows(block: TableBlock, values: ValueReader): BodyRow[] {
  const { binding = '', columns, rowStyleWhen = [], groups } = block;
  const own =
    columns.some((column) => column.cell !== undefined) ||
    rowStyleWhen.length > 0 ||
    groups?.header !== undefined;
  const items = own ? values.eachItem(binding) : undefined;
  const count = values.list(binding).length;
  const rows: BodyRow[] = [];
  let from = 0;
  const key = (at: number) => values.text(`${binding}.${at}.${groups?.by}`);
  const close = (end: number) => {
    if (groups?.subtotal && end > from) {
      rows.push({ group: 'subtotal', cells: subtotals(block, values, from, end) });
    }
  };
  for (let i = 0; i < count; i++) {
    const item = items?.[i];
    if (groups && (i === 0 || key(i) !== key(i - 1))) {
      close(i);
      from = i;
      const head: Run[][] = columns.map(() => []);
      const runs = groups.header;
      head[0] =
        runs && item
          ? cellRuns(runs, item, `${block.id}.groups.header`)
          : [{ r: 'text', text: key(i) }];
      rows.push({ group: 'header', cells: head });
    }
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
    if (held.length === 0) rows.push({ cells });
    else rows.push({ cells, style: Object.assign({}, ...held.map((rule) => rule.style)) });
  }
  close(count);
  return rows;
}

/** The subtotal row of the items from `from` up to `end`: its label, and the sums of its columns. */
function subtotals(block: TableBlock, values: ValueReader, from: number, end: number): Run[][] {
  const { binding = '', columns, groups } = block;
  const sums = groups?.subtotal;
  const summed = new Set(sums?.columns);
  const label = columns.findIndex(({ path }) => path === undefined || !summed.has(path));
  return columns.map(({ path, format }, column): Run[] => {
    if (path !== undefined && summed.has(path)) {
      let total = Decimal.of(0n);
      for (let i = from; i < end; i++) {
        const found = values.number(`${binding}.${i}.${path}`);
        if (found) total = total.add(found);
      }
      const where = `${block.id}.groups.subtotal`;
      const text = format === undefined ? total.toString() : formatValue(total, format, where);
      return [{ r: 'text', text }];
    }
    return column === label ? (sums?.label ?? []) : [];
  });
}

/** The footer row's cells. */
export const footerCells = ({ columns }: TableBlock): Run[][] =>
  columns.map((column) => column.footer ?? []);
