import type { BreakOpportunity } from '@pageloom/engine';
import type { TableBox } from './layout';

/** Divides a table between two rows. Repeated rows stay out of the later part's children. */
export function fragment(box: TableBox, { at }: BreakOpportunity): [TableBox, TableBox] {
  const part = (from: number, to: number): TableBox => ({
    ...box,
    height: to - from,
    children: box.children
      .filter((row) => row.y >= from && row.y < to)
      .map((row) => ({ ...row, y: row.y - from })),
    breaks: box.breaks
      .filter((found) => found.at > from && found.at < to)
      .map((found) => ({ ...found, at: found.at - from })),
  });
  return [part(0, at), part(at, box.height)];
}
