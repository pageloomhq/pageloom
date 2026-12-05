// Cells in columns, filled row by row. Each row is as high as its highest cell.
import type { Width } from '@pageloom/core';
import { type LayoutBox, type LayoutContext, renderError } from '@pageloom/engine';
import { columnLefts, placeCells } from '../shared/cells';
import { columnWidths } from '../shared/columns';
import {
  type ContainerBlock,
  type Decoration,
  decorationOf,
  innerWidth,
} from '../shared/container';
import { breaksOf, type GridRow } from './rows';

export interface GridContent extends Decoration {
  /** The rows that show something, for dividing the grid between them. */
  rows: GridRow[];
}

export type GridBox = LayoutBox<GridContent>;

/** The widths asked for, one for each column. */
export function columnsOf({ id, columns, widths }: ContainerBlock): (Width | undefined)[] {
  const count = columns ?? widths?.length ?? 0;
  if (count < 1 || (widths && widths.length !== count)) {
    const detail = 'A grid needs a count of columns, or a width for each.';
    throw renderError('render.unsupported', `${id}.columns`, detail);
  }
  return Array.from({ length: count }, (_, i) => widths?.[i]);
}

export function layout(block: ContainerBlock, ctx: LayoutContext, width: number): GridBox {
  const { children, gap = 0, align = 'stretch' } = block;
  const decoration = decorationOf(block);
  const { padding } = decoration;
  const inner = innerWidth(block, width);
  const wanted = columnsOf(block);
  const count = wanted.length;
  const widths = columnWidths(
    wanted,
    inner - gap * (count - 1),
    (column) =>
      ctx.measureChildren(
        children.filter((_, i) => i % count === column),
        { maxWidth: inner },
      ),
    block.id,
  );
  const lefts = columnLefts(widths, gap, padding.left);
  const boxes: LayoutBox[] = [];
  const rows: GridRow[] = [];
  let y = padding.top;
  for (let start = 0; start < children.length; start += count) {
    const made = children.slice(start, start + count).map((child, i) => {
      const [box] = ctx.layoutChildren([child], widths[i] as number);
      return box as LayoutBox;
    });
    // A row with nothing to show adds no gap.
    const shows = made.some((box) => box.height > 0);
    if (shows && rows.length > 0) y += gap;
    const { cells, height } = placeCells(made, lefts, y, align);
    boxes.push(...cells);
    if (shows) rows.push({ top: y, bottom: y + height, cells: boxes.length });
    y += height;
  }
  const height = y + padding.bottom;
  return {
    id: block.id,
    type: block.t,
    kind: 'block',
    x: 0,
    y: 0,
    width,
    height,
    content: { ...decoration, rows },
    children: boxes,
    breaks: breaksOf(rows, padding.bottom),
    keep: {},
    source: { blockId: block.id, path: block.id },
  };
}
