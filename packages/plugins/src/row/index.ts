import type { BlockPlugin } from '@pageloom/engine';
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
  measure({ children, gap = 0, padding = NO_PADDING }, ctx, constraints) {
    const around = padding.left + padding.right + gap * Math.max(0, children.length - 1);
    const sizes = children.map((child) => ctx.measureChildren([child], constraints));
    return {
      min: sizes.reduce((sum, { min }) => sum + min, around),
      max: sizes.reduce((sum, { max }) => sum + max, around),
    };
  },
  layout,
  draw: drawDecoration,
  tags: () => 'Div',
};
