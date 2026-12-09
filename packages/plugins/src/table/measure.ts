// What a table needs across: the widest word and line of each column, by its widths.
import type { Run } from '@pageloom/core';
import type { MeasureContext, Measurement, ResolvedStyle } from '@pageloom/engine';
import { type Range, sizeOfColumns } from '../shared/columns';
import { textContent } from '../shared/runs';
import { bodyRows, footerCells, hasFooter, hasHeader, type TableBlock, withColumns } from './data';
import { PADDING, staticRanges } from './static';

export interface TableRows {
  /** Each row's cells and the style its text is set in. */
  rows: {
    cells: Run[][];
    style: ResolvedStyle;
    kind: 'header' | 'body' | 'group' | 'subtotal' | 'empty' | 'footer';
  }[];
  hidden: boolean;
}

/** The rows of a table, in order. A table hidden for want of rows has none. */
export function tableRows(block: TableBlock, ctx: MeasureContext): TableRows {
  const body = bodyRows(block, ctx.values);
  const hidden = body.length === 0 && block.whenEmpty === 'hide';
  if (hidden) return { rows: [], hidden };
  const rows: TableRows['rows'] = [];
  if (hasHeader(block)) {
    const cells = block.columns.map((column) => column.header ?? []);
    rows.push({ cells, style: ctx.style, kind: 'header' });
  }
  for (const { cells, style, group } of body) {
    const own = style ? ctx.resolveStyle(style, ctx.style) : ctx.style;
    const kind = group === 'header' ? 'group' : (group ?? 'body');
    rows.push({ cells, style: own, kind });
  }
  if (body.length === 0) {
    rows.push({ cells: block.columns.map(() => []), style: ctx.style, kind: 'empty' });
  }
  if (hasFooter(block)) rows.push({ cells: footerCells(block), style: ctx.style, kind: 'footer' });
  return { rows, hidden };
}

/** The narrowest and widest a column's content may be set, padding included. */
export function columnRange(
  block: TableBlock,
  { rows }: TableRows,
  ctx: MeasureContext,
  column: number,
): Range {
  let min = 0;
  let max = 0;
  for (const row of rows) {
    // A group's heading runs across the table: it does not size the first column.
    if (row.kind === 'group') continue;
    const content = textContent(row.cells[column] ?? [], row.style, ctx, block.id);
    const size = ctx.text.measure(content);
    min = Math.max(min, size.min);
    max = Math.max(max, size.max);
  }
  // A column's `min` is not part of its content: `tableWidths` sets it, so other fill columns do not
  // keep room for it.
  return { min: min + 2 * PADDING, max: max + 2 * PADDING };
}

export function measure(given: TableBlock, ctx: MeasureContext): Measurement {
  const block = withColumns(given, ctx.values);
  const found = block.rows === undefined ? tableRows(block, ctx) : undefined;
  // A table hidden for want of rows takes no room.
  if (found?.hidden) return { min: 0, max: 0 };
  const range = found
    ? (column: number) => columnRange(block, found, ctx, column)
    : staticRanges(block, ctx);
  return sizeOfColumns(
    block.columns.map((column) => column.width),
    (column) => {
      const { min, max } = range(column);
      const least = block.columns[column]?.min ?? 0;
      return { min: Math.max(min, least), max: Math.max(max, least) };
    },
    0,
  );
}
