// How wide the columns of a row or grid are (adr/0041).
import type { Width } from '@pageloom/core';
import { renderError } from '@pageloom/engine';

// Percentages are fractions, which need not add up exactly.
const SLACK = 0.001;

export interface Range {
  min: number;
  max: number;
}

/**
 * Points and percentages are taken first, percentages of the width left by the gaps. `auto` columns
 * take what their content needs, shrinking towards its narrowest as room runs short, and `fill`
 * columns, the default, share what is left equally. `measure` is asked about a column only when
 * some column is `auto`.
 */
export function columnWidths(
  wanted: readonly (Width | undefined)[],
  available: number,
  measure: (column: number) => Range,
  id: string,
): number[] {
  const tooWide = () =>
    renderError('render.unsupported', id, 'The columns do not fit in the width.');
  if (!(available > 0)) throw tooWide();
  const widths: (number | undefined)[] = wanted.map((width = 'fill') => {
    if (typeof width === 'number') return width;
    return width.endsWith('%') ? (Number.parseFloat(width) / 100) * available : undefined;
  });
  const used = widths.reduce<number>((sum, width) => sum + (width ?? 0), 0);
  let rest = available - used;
  if (rest < -SLACK) throw tooWide();

  const open = widths.flatMap((width, i) => (width === undefined ? [i] : []));
  const auto = open.filter((i) => wanted[i] === 'auto');
  const fill = open.filter((i) => wanted[i] !== 'auto');
  if (auto.length > 0) {
    const ranges = auto.map(measure);
    // Fill columns are equal, so each keeps room for the widest word among them.
    const kept = fill.length * Math.max(0, ...fill.map((i) => measure(i).min));
    const room = rest - kept;
    const least = ranges.reduce((sum, { min }) => sum + min, 0);
    const most = ranges.reduce((sum, { max }) => sum + max, 0);
    if (least > room + SLACK) throw tooWide();
    // Between the narrowest and the widest, each gets the same share of what it would still take.
    const share = most > room && most > least ? (room - least) / (most - least) : 1;
    for (const [at, column] of auto.entries()) {
      const { min, max } = ranges[at] as Range;
      const width = most > room ? min + (max - min) * share : max;
      widths[column] = width;
      rest -= width;
    }
  }
  for (const column of fill) widths[column] = rest / fill.length;
  if (widths.some((width) => !((width as number) > 0))) throw tooWide();
  return widths as number[];
}
