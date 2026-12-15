// Blocks one under another, with padding around them and a gap between them.
import type { BuiltInBlock } from '@pageloom/core';
import type { LayoutBox, LayoutContext } from '@pageloom/engine';
import {
  type ContainerBlock,
  type Decoration,
  decorationOf,
  fadeOf,
  innerWidth,
} from '../shared/container';
import { breaksBetween } from '../shared/divide';

export type StackBlock = ContainerBlock & BuiltInBlock;
export type StackBox = LayoutBox<Decoration>;

export function layout(block: StackBlock, ctx: LayoutContext, width: number): StackBox {
  const { gap = 0 } = block;
  const content = decorationOf(block);
  const { padding } = content;
  const inner = innerWidth(block, width);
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
    content,
    children,
    breaks: breaksBetween(children, padding.bottom),
    keep: {},
    source: { blockId: block.id, path: block.id },
    ...fadeOf(block),
  };
}
