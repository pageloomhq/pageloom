// Blocks one under another, with padding around them and a gap between them.
import type { Box, Paint, Stroke } from '@pageloom/core';
import { type LayoutBox, type LayoutContext, renderError } from '@pageloom/engine';
import { breaksBetween } from './breaks';
import { NO_PADDING, type StackBlock } from './data';

/** What a stack's box is drawn from, and what dividing it needs. */
export interface StackContent {
  padding: Box;
  background?: Paint;
  border?: Partial<Record<'top' | 'right' | 'bottom' | 'left', Stroke>>;
}

export type StackBox = LayoutBox<StackContent>;

export function layout(block: StackBlock, ctx: LayoutContext, width: number): StackBox {
  const { gap = 0, padding = NO_PADDING, background, border } = block;
  const inner = width - padding.left - padding.right;
  if (!(inner > 0)) {
    throw renderError('render.unsupported', `${block.id}.padding`, 'It leaves no room.');
  }
  let y = padding.top;
  // A child with no height, such as a table hidden for want of rows, adds no gap either.
  let seen = false;
  const children = ctx.layoutChildren(block.children, inner).map((child) => {
    if (child.height > 0) {
      if (seen) y += gap;
      seen = true;
    }
    const placed = { ...child, x: padding.left, y };
    y += child.height;
    return placed;
  });
  const height = y + padding.bottom;
  return {
    id: block.id,
    type: block.t,
    kind: 'block',
    x: 0,
    y: 0,
    width,
    height,
    content: {
      padding,
      ...(background && { background }),
      ...(border && { border }),
    },
    children,
    breaks: breaksBetween(children, padding.bottom),
    keep: {},
    source: { blockId: block.id, path: block.id },
  };
}
