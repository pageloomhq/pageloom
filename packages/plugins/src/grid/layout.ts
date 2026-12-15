// Cells in columns, filled row by row. Each row is as high as its highest cell.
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
import { cellsByColumn, columnsOf } from './columns';
import { breaksOf, type GridRow } from './rows';

export interface GridContent extends Decoration {
  /** The rows that show something, for dividing the grid between them. */
  rows: GridRow[];
}

export type GridBox = LayoutBox<GridContent>;

export function layout(block: ContainerBlock, ctx: LayoutContext, width: number): GridBox {
  const { children, gap = 0, align = 'stretch' } = block;
  const decoration = decorationOf(block);
  const { padding } = decoration;
  const inner = innerWidth(block, width);
  const wanted = columnsOf(block);
  const count = wanted.length;
  const byColumn = cellsByColumn(children, count);
  const widths = columnWidths(
    wanted,
    inner - gap * (count - 1),
    (column) => ctx.measureChildren(byColumn[column] ?? [], { maxWidth: inner }),
    block.id,
  );
  const lefts = columnLefts(widths, gap, padding.left);
  const boxes: LayoutBox[] = [];
  const rows: GridRow[] = [];
  let y = padding.top;
  for (let start = 0; start < children.length; start += count) {
    const made = children
      .slice(start, start + count)
      .map((child, i) => laidOut(ctx, child, widths[i] as number));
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
    ...fadeOf(block),
  };
}
