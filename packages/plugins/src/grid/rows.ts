import type { BreakOpportunity } from '@pageloom/engine';

/** A row that shows something: where it stands, and how many cells come up to its end. */
export interface GridRow {
  top: number;
  bottom: number;
  cells: number;
}

/** A grid may divide after each row but the last, leaving the padding below. */
export const breaksOf = (rows: readonly GridRow[], bottom: number): BreakOpportunity[] =>
  rows
    .slice(0, -1)
    .map((row) => ({ at: row.bottom + bottom, cost: 0, kind: 'between-rows' as const }));
