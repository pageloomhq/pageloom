import type { BlockPlugin } from '@pageloom/engine';
import { sizeOfColumns } from '../shared/columns';
import {
  type ContainerBlock,
  containerIssues,
  drawDecoration,
  NO_PADDING,
} from '../shared/container';
import { issue } from '../shared/issues';
import { cellsByColumn, columnsOf, MAX_COLUMNS } from './columns';
import { fragment } from './fragment';
import { type GridContent, layout } from './layout';
import { gridSchema } from './schema';

export const grid: BlockPlugin<ContainerBlock, GridContent> = {
  apiVersion: 1,
  holdsChildren: true,
  type: 'grid',
  version: 1,
  schema: gridSchema,
  defaults: { children: [] },
  validate(block, { path }) {
    const issues = containerIssues(block, path, []);
    const count = block.columns ?? block.widths?.length ?? 0;
    const agree = !block.widths || block.widths.length === count;
    if (count < 1 || count > MAX_COLUMNS || !agree) {
      const detail = `A grid needs 1 to ${MAX_COLUMNS} columns, or a width for each.`;
      issues.push(issue('render.unsupported', `${path}.columns`, detail));
    }
    return issues;
  },
  dataPaths: () => [],
  measure(block, ctx, constraints) {
    const { gap = 0, padding = NO_PADDING } = block;
    const wanted = columnsOf(block);
    const byColumn = cellsByColumn(block.children, wanted.length);
    const size = sizeOfColumns(
      wanted,
      (column) => ctx.measureChildren(byColumn[column] ?? [], constraints),
      gap * (wanted.length - 1),
    );
    const around = padding.left + padding.right;
    return { min: size.min + around, max: size.max + around };
  },
  layout,
  fragment,
  draw: drawDecoration,
  tags: () => 'Div',
  decorative: true,
};
