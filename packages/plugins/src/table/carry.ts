// What a bound table shows at each break: a carried total, continuation notes, and its footer row
// on every page (adr/0074).
import { Decimal, type Run } from '@pageloom/core';
import { formatValue, type ValueReader } from '@pageloom/engine';
import type { TableBlock } from './data';

/** The labels of the carried and brought totals, unless `continuationRows` gives its own. */
export const CARRY_LABELS = { top: 'Brought forward', bottom: 'Carried forward' } as const;

/** The column whose values are totalled at each break, if the table carries one. */
export function carriedColumn({ carryForward, columns }: TableBlock): number | undefined {
  if (carryForward === undefined) return undefined;
  const at = columns.findIndex((column) => column.path === carryForward);
  return at < 0 ? undefined : at;
}

/**
 * The total of the carried column, as text in its format: the first before any row, then through
 * each row in turn. Nothing adds nothing.
 */
export function runningTotals(block: TableBlock, values: ValueReader): string[] | undefined {
  const column = carriedColumn(block);
  if (column === undefined) return undefined;
  const { binding = '', columns, id } = block;
  const { path = '', format } = columns[column] ?? {};
  const where = `${id}.carryForward`;
  const show = (value: Decimal) =>
    format === undefined ? value.toString() : formatValue(value, format, where);
  let total = Decimal.of(0n);
  const shown = [show(total)];
  values.list(binding).forEach((_, i) => {
    const found = values.number(`${binding}.${i}.${path}`);
    if (found) total = total.add(found);
    shown.push(show(total));
  });
  return shown;
}

/** The runs of the rows a break adds above and below it; none where the table asks for nothing. */
export function breakLabels(block: TableBlock): { top: Run[]; bottom: Run[] } {
  const { continuationRows = {} } = block;
  const carries = carriedColumn(block) !== undefined;
  const label = (side: 'top' | 'bottom'): Run[] =>
    continuationRows[side] ?? (carries ? [{ r: 'text', text: CARRY_LABELS[side] }] : []);
  return { top: label('top'), bottom: label('bottom') };
}

/** Whether a table adds rows at its breaks. */
export const addsAtBreaks = (block: TableBlock) =>
  block.carryForward !== undefined ||
  block.continuationRows?.top !== undefined ||
  block.continuationRows?.bottom !== undefined ||
  block.footer === 'everyPage';
