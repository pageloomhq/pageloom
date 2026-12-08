import type { Column } from '@pageloom/core';
import { columnWidths, type Range } from '../shared/columns';

// Lengths are sums of fractions, which need not add up exactly.
const SLACK = 0.001;

/**
 * Points and percentages first; `auto` columns take what their content needs and `fill` columns
 * share what is left (adr/0041). A column that would get less than its `min` gets the `min`, and the
 * others share the rest. A column of a set width in points keeps it.
 */
export function tableWidths(
  columns: readonly Column[],
  width: number,
  measure: (column: number) => Range,
  id: string,
): number[] {
  let wanted = columns.map((column) => column.width);
  // Each pass sets at least one more column to its minimum, so there are at most as many as columns.
  for (;;) {
    const widths = columnWidths(wanted, width, measure, id);
    const short = (found: number, i: number) => {
      const least = columns[i]?.min;
      return least !== undefined && typeof wanted[i] !== 'number' && found < least - SLACK;
    };
    if (!widths.some(short)) return widths;
    wanted = wanted.map((set, i) =>
      short(widths[i] as number, i) ? (columns[i]?.min as number) : set,
    );
  }
}
