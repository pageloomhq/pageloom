import type { BlockPlugin } from '@pageloom/engine';
import { NO_PADDING, type StackBlock } from './data';
import { draw } from './draw';
import { fragment } from './fragment';
import { layout, type StackContent } from './layout';
import { stackSchema } from './schema';
import { validate } from './validate';

export const stack: BlockPlugin<StackBlock, StackContent> = {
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
  fragment,
  draw,
  tags: () => 'Div',
};
