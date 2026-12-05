// One line of cells side by side, for a row, or each row of a grid.
import type { Align } from '@pageloom/core';
import type { LayoutBox } from '@pageloom/engine';

/**
 * Places boxes already laid out at the widths of their columns, with their top at `top`. Returns
 * them and the height of the line. `stretch` makes every box as high as the line.
 */
export function placeCells(
  boxes: readonly LayoutBox[],
  lefts: readonly number[],
  top: number,
  align: Align,
): { cells: LayoutBox[]; height: number } {
  const height = Math.max(0, ...boxes.map((box) => box.height));
  const share = align === 'center' ? 0.5 : align === 'end' ? 1 : 0;
  const cells = boxes.map((box, i) => ({
    ...box,
    x: lefts[i] as number,
    y: top + (height - box.height) * share,
    // A block with nothing in it, such as a table hidden for want of rows, stays so.
    height: align === 'stretch' && box.height > 0 ? height : box.height,
  }));
  return { cells, height };
}

/** Where each column starts, from the left padding on. */
export function columnLefts(widths: readonly number[], gap: number, start: number): number[] {
  let x = start;
  return widths.map((width) => {
    const left = x;
    x += width + gap;
    return left;
  });
}
