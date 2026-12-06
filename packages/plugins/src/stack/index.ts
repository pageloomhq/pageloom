import type { BlockPlugin } from '@pageloom/engine';
import { type Decoration, drawDecoration, NO_PADDING } from '../shared/container';
import { divide } from '../shared/divide';
import { layout, type StackBlock } from './layout';
import { stackSchema } from './schema';
import { validate } from './validate';

export const stack: BlockPlugin<StackBlock, Decoration> = {
  apiVersion: 1,
  holdsChildren: true,
  type: 'stack',
  version: 1,
  schema: stackSchema,
  defaults: { children: [] },
  validate,
  dataPaths: () => [],
  measure(block, ctx, constraints) {
    const { left, right } = block.padding ?? NO_PADDING;
    const maxWidth = Math.max(0, constraints.maxWidth - left - right);
    const inner = ctx.measureChildren(block.children, { ...constraints, maxWidth });
    return { min: inner.min + left + right, max: inner.max + left + right };
  },
  layout,
  fragment: divide,
  draw: drawDecoration,
  tags: () => 'Div',
  decorative: true,
};
