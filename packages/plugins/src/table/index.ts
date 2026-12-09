import type { BlockPlugin } from '@pageloom/engine';
import { runPaths, textRequests } from '../shared/runs';
import { addsAtBreaks, breakLabels, runningTotals } from './carry';
import { bodyRows, footerCells, hasFooter, hasHeader, type TableBlock, withColumns } from './data';
import { draw } from './draw';
import { fragment } from './fragment';
import { type CellContent, layout } from './layout';
import { measure } from './measure';
import { tableSchema } from './schema';
import { validate } from './validate';

export const table: BlockPlugin<TableBlock, CellContent> = {
  apiVersion: 1,
  // The blocks of a static table's cells (adr/0072).
  holdsChildren: 'cells',
  type: 'table',
  version: 1,
  schema: tableSchema,
  defaults: { columns: [] },
  validate,
  dataPaths({ binding, columns, continuationRows = {}, columnsFrom, groups }) {
    // The cells and header of added columns name the places of their items: nothing to check here.
    const outside = [
      ...(columnsFrom ? [columnsFrom.binding] : []),
      ...columns.flatMap((column) => [
        ...runPaths(column.header ?? []),
        ...runPaths(column.footer ?? []),
      ]),
      ...runPaths([...(continuationRows.top ?? []), ...(continuationRows.bottom ?? [])]),
    ];
    if (binding === undefined) return outside;
    // A cell's fields name the row's item.
    const bound = columns.flatMap(({ path, cell = [] }) => [
      ...(path ? [path] : []),
      ...cell.flatMap((run) => (run.r === 'field' ? [run.path] : [])),
    ]);
    const grouped = groups
      ? [groups.by, ...(groups.subtotal?.columns ?? []), ...runPaths(groups.header ?? [])]
      : [];
    bound.push(...grouped);
    return [...outside, binding, ...bound.map((path) => `${binding}.${path}`)];
  },
  resources(given, _, values) {
    const block = withColumns(given, values);
    // The blocks in a static table's cells ask for their own.
    if (block.rows !== undefined) return [];
    const header = hasHeader(block) ? block.columns.map((column) => column.header ?? []) : [];
    const footer = hasFooter(block) ? footerCells(block) : [];
    const outside = textRequests([...header, ...footer].flat(), block.id);
    // A row whose style a rule sets may need other fonts.
    const rows = bodyRows(block, values).flatMap(({ cells, style }) =>
      textRequests(cells.flat(), block.id).map((request) =>
        style && request.kind === 'text'
          ? {
              ...request,
              // A named style on a run is the run's own; the row's applies under one set inline.
              style:
                typeof request.style === 'object'
                  ? { ...style, ...request.style }
                  : (request.style ?? style),
            }
          : request,
      ),
    );
    // What its breaks add: their labels and the totals they may show (adr/0074).
    const { top, bottom } = breakLabels(block);
    const totals = (runningTotals(block, values) ?? []).map((text) => ({
      r: 'text' as const,
      text,
    }));
    const atBreaks = addsAtBreaks(block)
      ? textRequests([...top, ...bottom, ...totals], block.id)
      : [];
    return [...outside, ...rows, ...atBreaks];
  },
  measure,
  layout,
  fragment,
  draw,
  tags: () => 'Table',
  decorative: true,
};
