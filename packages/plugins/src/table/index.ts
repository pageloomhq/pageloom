import type { BlockPlugin } from '@pageloom/engine';
import { textRequests } from '../shared/runs';
import { bodyRows, hasHeader, type TableBlock } from './data';
import { draw } from './draw';
import { fragment } from './fragment';
import { type CellContent, layout } from './layout';
import { tableSchema } from './schema';
import { validate } from './validate';

export const table: BlockPlugin<TableBlock, CellContent> = {
  apiVersion: 1,
  type: 'table',
  version: 1,
  schema: tableSchema,
  defaults: { columns: [] },
  validate,
  dataPaths({ binding, columns }) {
    const header = columns.flatMap((column) =>
      (column.header ?? []).flatMap((run) => (run.r === 'field' ? [run.path] : [])),
    );
    if (binding === undefined) return header;
    const bound = columns.flatMap(({ path }) => (path ? [`${binding}.${path}`] : []));
    return [...header, binding, ...bound];
  },
  resources(block, _, values) {
    const header = hasHeader(block) ? block.columns.map((column) => column.header ?? []) : [];
    return textRequests([...header, ...bodyRows(block, values).flat()].flat(), block.id);
  },
  // Columns of fixed width set the least; the others take what there is.
  measure: ({ columns }, _, { maxWidth }) => ({
    min: columns.reduce((sum, { width }) => sum + (typeof width === 'number' ? width : 0), 0),
    max: maxWidth,
  }),
  layout,
  fragment,
  draw,
  tags: () => 'Table',
};
