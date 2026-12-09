// Columns: what a part of the flow stands as, and where the paginator may divide it.
import type { Block, BuiltInBlock } from '@pageloom/core';
import {
  type BreakOpportunity,
  type LayoutBox,
  type LayoutContext,
  renderError,
} from '@pageloom/engine';
import { balance, boxOf, type Filled, type Item, insideBreaks, type Memo, type Spec } from './flow';

export type ColumnsBlock = Extract<BuiltInBlock, { t: 'columns' }>;

/** What a box of the block is made from again when it is divided. */
export interface FlowContent {
  spec: Spec;
  /** All that this part of the flow holds, in order. */
  queue: Item[];
}
export type ColumnsBox = LayoutBox<FlowContent>;

const SLACK = 0.001;

/** The column widths and places, in a box of this width. */
export function specOf(block: ColumnsBlock, width: number): Spec {
  const { count, gap = 0, widths: weights = [] } = block;
  const room = width - gap * (count - 1);
  const wanted = Array.from({ length: count }, (_, i) => weights[i] ?? 1);
  const total = wanted.reduce((sum, weight) => sum + weight, 0);
  const widths = wanted.map((weight) => (room * weight) / total);
  if (!widths.every((own) => own > 0)) {
    throw renderError('render.unsupported', block.id, 'The columns leave no room.');
  }
  let left = 0;
  const lefts = widths.map((own) => {
    const at = left;
    left += own + gap;
    return at;
  });
  const equal = widths.every((own) => Math.abs(own - (widths[0] as number)) <= SLACK);
  return { widths, lefts, gap, equal };
}

/**
 * The heights at which a column may end: after a block, or inside one that may divide, in a column
 * of each width. The paginator takes the latest that fits its room.
 */
function endings(ctx: LayoutContext, spec: Spec, queue: readonly Item[], memo: Memo): number[] {
  const found = new Set<number>();
  for (const width of new Set(spec.widths)) {
    let y = 0;
    let shown = false;
    queue.forEach((item, i) => {
      const box = boxOf(ctx, item, width, memo);
      if (!box) return;
      if (box.keep.breakBefore === 'column') {
        y = 0;
        shown = false;
      }
      const top = shown && box.height > 0 ? y + spec.gap : y;
      if (spec.equal) for (const inside of insideBreaks(box)) found.add(top + inside.at);
      y = top + box.height;
      shown ||= box.height > 0;
      if (i < queue.length - 1 && !box.keep.keepWithNext) found.add(y);
    });
  }
  return [...found].sort((a, b) => a - b);
}

/** A box for the filled columns, which may be divided at the heights where a column may end. */
export function boxFor(
  block: { id: string },
  width: number,
  ctx: LayoutContext,
  spec: Spec,
  queue: Item[],
  filled: Filled,
  memo: Memo,
): ColumnsBox {
  const breaks = endings(ctx, spec, queue, memo)
    .filter((at) => at > SLACK && at < filled.height - SLACK)
    .map((at): BreakOpportunity => ({ at, cost: 0, kind: 'between-children' }));
  return {
    id: block.id,
    type: 'columns',
    kind: 'block',
    x: 0,
    y: 0,
    width,
    height: filled.height,
    content: { spec, queue },
    children: filled.children,
    breaks,
    keep: {},
    source: { blockId: block.id, path: block.id },
  };
}

/** The flow in columns as low as they may be; more forced column breaks than columns is an error. */
export function settle(
  block: { id: string },
  width: number,
  ctx: LayoutContext,
  spec: Spec,
  queue: Item[],
): ColumnsBox {
  const memo: Memo = new Map();
  const filled = balance(ctx, spec, queue, memo);
  if (filled.rest.length > 0) {
    const detail = 'More column breaks than columns.';
    throw renderError('render.unsupported', block.id, detail);
  }
  return boxFor(block, width, ctx, spec, queue, filled, memo);
}

export function layout(block: ColumnsBlock, ctx: LayoutContext, width: number): ColumnsBox {
  const queue = block.children.map((child: Block): Item => ({ block: child }));
  return settle(block, width, ctx, specOf(block, width), queue);
}
