// Blocks side by side, as high as the highest. A row is never divided between pages.
import type { LayoutBox, LayoutContext } from '@pageloom/engine';
import { columnLefts, placeCells } from '../shared/cells';
import { columnWidths } from '../shared/columns';
import {
  type ContainerBlock,
  type Decoration,
  decorationOf,
  fadeOf,
  innerWidth,
} from '../shared/container';
import { laidOut } from '../shared/laid';

export function layout(
  block: ContainerBlock,
  ctx: LayoutContext,
  width: number,
): LayoutBox<Decoration> {
  const { children, gap = 0, align = 'stretch', widths: wanted = [] } = block;
  const content = decorationOf(block);
  const { padding } = content;
  const inner = innerWidth(block, width);
  // Widths go to the children in order; a child without one fills.
  const widths =
    children.length === 0
      ? []
      : columnWidths(
          children.map((_, i) => wanted[i]),
          inner - gap * (children.length - 1),
          (i) => {
            const child = children.slice(i, i + 1);
            return ctx.measureChildren(child, { maxWidth: inner });
          },
          block.id,
        );
  const boxes = children.map((child, i) => laidOut(ctx, child, widths[i] as number));
  const lefts = columnLefts(widths, gap, padding.left);
  const { cells, height } = placeCells(boxes, lefts, padding.top, align);
  return {
    id: block.id,
    type: block.t,
    kind: 'block',
    x: 0,
    y: 0,
    width,
    height: padding.top + height + padding.bottom,
    content,
    children: cells,
    breaks: [],
    keep: { allowSplit: false },
    source: { blockId: block.id, path: block.id },
    ...fadeOf(block),
  };
}
