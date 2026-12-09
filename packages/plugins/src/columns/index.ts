import type { BlockPlugin } from '@pageloom/engine';
import { fragment } from './fragment';
import { type ColumnsBlock, type FlowContent, layout } from './layout';
import { columnsSchema } from './schema';
import { validate } from './validate';

export const columns: BlockPlugin<ColumnsBlock, FlowContent> = {
  apiVersion: 1,
  holdsChildren: true,
  type: 'columns',
  version: 1,
  schema: columnsSchema,
  defaults: { count: 2, children: [] },
  validate,
  dataPaths: () => [],
  measure(block, ctx, constraints) {
    const { count, gap = 0 } = block;
    const between = gap * (count - 1);
    const own = Math.max(0, (constraints.maxWidth - between) / count);
    const inner = ctx.measureChildren(block.children, { ...constraints, maxWidth: own });
    return { min: inner.min * count + between, max: inner.max * count + between };
  },
  layout,
  fragment,
  // The blocks in the columns draw themselves.
  draw: () => {},
  tags: () => 'Div',
  decorative: true,
};
