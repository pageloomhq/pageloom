// Blocks one under another, with padding around them and a gap between them.
import type { Box, Paint, Stroke } from '@pageloom/core';
import {
  type BreakOpportunity,
  type LayoutBox,
  type LayoutContext,
  renderError,
} from '@pageloom/engine';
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
  const children = ctx.layoutChildren(block.children, inner).map((child, i) => {
    if (i > 0) y += gap;
    const placed = { ...child, x: padding.left, y };
    y += child.height;
    return placed;
  });
  const height = y + padding.bottom;
  // A break leaves the part above with its own padding below.
  const breaks = children.slice(0, -1).flatMap((child): BreakOpportunity[] => {
    const at = child.y + child.height + padding.bottom;
    return at < height ? [{ at, cost: 0, kind: 'between-children' }] : [];
  });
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
    breaks,
    keep: {},
    source: { blockId: block.id, path: block.id },
  };
}
