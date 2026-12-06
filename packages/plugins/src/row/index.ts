import type { BlockPlugin } from '@pageloom/engine';
import { sizeOfColumns } from '../shared/columns';
import {
  type ContainerBlock,
  containerIssues,
  type Decoration,
  drawDecoration,
  NO_PADDING,
} from '../shared/container';
import { layout } from './layout';
import { rowSchema } from './schema';

export const row: BlockPlugin<ContainerBlock, Decoration> = {
  apiVersion: 1,
  holdsChildren: true,
  type: 'row',
  version: 1,
  schema: rowSchema,
  defaults: { children: [] },
  // Dividing a row between pages is item 2.2.
  validate: (block, { path }) => containerIssues(block, path, ['columns', 'allowSplit']),
  dataPaths: () => [],
  measure({ children, widths = [], gap = 0, padding = NO_PADDING }, ctx, constraints) {
    const size = sizeOfColumns(
      children.map((_, at) => widths[at]),
      (at) => ctx.measureChildren(children.slice(at, at + 1), constraints),
      gap * Math.max(0, children.length - 1),
    );
    const around = padding.left + padding.right;
    return { min: size.min + around, max: size.max + around };
  },
  layout,
  draw: drawDecoration,
  tags: () => 'Div',
  decorative: true,
};
