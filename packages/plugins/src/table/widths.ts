import type { Column } from '@pageloom/core';
import { renderError } from '@pageloom/engine';

// Percentages are fractions, which need not add up exactly.
const SLACK = 0.001;

/** Fixed and percentage widths first; the other columns share what is left. */
export function columnWidths(columns: readonly Column[], width: number, id: string): number[] {
  const set = columns.map(({ width: wanted = 'fill' }) => {
    if (typeof wanted === 'number') return wanted;
    return wanted.endsWith('%') ? (Number.parseFloat(wanted) / 100) * width : undefined;
  });
  const used = set.reduce<number>((sum, value) => sum + (value ?? 0), 0);
  const open = set.filter((value) => value === undefined).length;
  const share = open > 0 ? (width - used) / open : 0;
  if (used > width + SLACK || (open > 0 && !(share > 0))) {
    throw renderError('render.unsupported', id, 'The columns are wider than the table.');
  }
  return set.map((value) => value ?? share);
}
