import { type BreakOpportunity, type LayoutContext, renderError } from '@pageloom/engine';
import { fill, type Memo } from './flow';
import { boxFor, type ColumnsBox, settle } from './layout';

/**
 * Divides the flow at a height: the columns of the part above are filled up to it, and what is left
 * is set again in columns as low as they may be (adr/0076).
 */
export function fragment(
  box: ColumnsBox,
  { at }: BreakOpportunity,
  ctx: LayoutContext,
): [ColumnsBox, ColumnsBox] {
  const { spec, queue } = box.content as NonNullable<ColumnsBox['content']>;
  const memo: Memo = new Map();
  const head = fill(ctx, spec, queue, at, memo);
  if (head.rest.length === 0 || head.rest.length === queue.length) {
    throw renderError('render.block_too_tall', box.id, 'No block to divide at.');
  }
  const taken = queue.length - head.rest.length;
  // A block divided between columns is in both parts.
  const split = head.rest[0] !== queue[taken];
  const part = boxFor(
    box,
    box.width,
    ctx,
    spec,
    queue.slice(0, taken + (split ? 1 : 0)),
    head,
    memo,
  );
  return [part, settle(box, box.width, ctx, spec, head.rest)];
}
