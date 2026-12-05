import type { BlockPlugin } from '@pageloom/engine';
import {
  type ContainerBlock,
  containerIssues,
  drawDecoration,
  NO_PADDING,
} from '../shared/container';
import { fragment } from './fragment';
import { columnsOf, type GridContent, layout } from './layout';
import { gridSchema } from './schema';

export const grid: BlockPlugin<ContainerBlock, GridContent> = {
  apiVersion: 1,
  holdsChildren: true,
  type: 'grid',
  version: 1,
  schema: gridSchema,
  defaults: { children: [] },
  validate: (block, { path }) => containerIssues(block, path, []),
  dataPaths: () => [],
  measure(block, ctx, constraints) {
    const { gap = 0, padding = NO_PADDING } = block;
    const count = columnsOf(block).length;
    const around = padding.left + padding.right + gap * (count - 1);
    // As if every column were as wide as the widest cell.
    const cell = ctx.measureChildren(block.children, constraints);
    return { min: cell.min * count + around, max: cell.max * count + around };
  },
  layout,
  fragment,
  draw: drawDecoration,
  tags: () => 'Div',
};
