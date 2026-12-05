// How wide the columns of a row or grid are (adr/0041).
import type { Width } from '@pageloom/core';
import { renderError } from '@pageloom/engine';

// Percentages are fractions, which need not add up exactly.
const SLACK = 0.001;

export interface Range {
  min: number;
  max: number;
}

const percent = (width: string) => Number.parseFloat(width) / 100;

/**
 * The narrowest and widest useful widths of columns side by side, gaps included: what their widths
 * ask for, given what the content of each needs. `content` is not asked about columns of a set
 * width in points.
 */
export function sizeOfColumns(
  wanted: readonly (Width | undefined)[],
  content: (column: number) => Range,
  gaps: number,
): Range {
  const ranges = wanted.map((width) => (typeof width === 'number' ? undefined : width));
  const found = wanted.map((width, i) => (typeof width === 'number' ? undefined : content(i)));
  const along = (side: keyof Range) => {
    let fixed = 0;
    let shares = 0;
    let auto = 0;
    let fills = 0;
    let widest = 0;
    // The least the columns must have together for a percentage to give its content room.
    let forShares = 0;
    for (const [i, width] of wanted.entries()) {
      const needed = found[i]?.[side] ?? 0;
      const kind = ranges[i] ?? 'fill';
      if (typeof width === 'number') fixed += width;
      else if (kind === 'auto') auto += needed;
      else if (kind === 'fill') {
        fills++;
        widest = Math.max(widest, needed);
      } else {
        const share = percent(kind);
        shares += share;
        if (share > 0) forShares = Math.max(forShares, needed / share);
      }
    }
    const rest = fixed + auto + fills * widest;
    // Fill columns are equal, and the percentages leave them what is left.
    const whole = shares < 1 ? rest / (1 - shares) : rest;
    return Math.max(whole, forShares) + gaps;
  };
  return { min: along('min'), max: along('max') };
}

/**
 * Points and percentages are taken first, percentages of the width left by the gaps. `auto` columns
 * take what their content needs, shrinking towards its narrowest as room runs short, and `fill`
 * columns, the default, share what is left equally. A column may get no width only if nothing in
 * it would take any. `measure` is asked about a column only when some column is `auto`, or gets
 * no width.
 */
export function columnWidths(
  wanted: readonly (Width | undefined)[],
  available: number,
  measure: (column: number) => Range,
  id: string,
): number[] {
  const tooWide = () =>
    renderError('render.unsupported', id, 'The columns do not fit in the width.');
  if (!(available > -SLACK)) throw tooWide();
  const widths: (number | undefined)[] = wanted.map((width = 'fill') => {
    if (typeof width === 'number') return width;
    return width.endsWith('%') ? percent(width) * available : undefined;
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
    // Not `Math.max(...)`: there may be more columns than a call takes arguments.
    const widest = fill.reduce((most, i) => Math.max(most, measure(i).min), 0);
    const kept = fill.length * widest;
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
  return widths.map((width, i) => {
    const found = width as number;
    if (found > SLACK) return found;
    if (!(found > -SLACK) || measure(i).max > 0) throw tooWide();
    return 0;
  });
}
