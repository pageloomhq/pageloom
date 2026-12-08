import type { BreakOpportunity, LayoutContext } from '@pageloom/engine';
import type { TableBox } from './layout';
import { insideBreaks, roomForRows, splitRow } from './split';

/**
 * Divides a table between two rows, or inside a row taller than a page (adr/0073). Repeated rows
 * stay out of the later part's children.
 */
export function fragment(
  box: TableBox,
  opportunity: BreakOpportunity,
  ctx: LayoutContext,
): [TableBox, TableBox] {
  const { at } = opportunity;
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
  if (opportunity.kind !== 'inside-row') return [part(0, at), part(at, box.height)];

  const row = box.children.find((found) => found.y < at && at < found.y + found.height);
  if (!row) return [part(0, at), part(at, box.height)];
  const [head, tail] = splitRow(row, at - row.y, ctx);
  const end = row.y + row.height;
  // The rows under the divided one move up to follow what is left of it.
  const shift = end - tail.height;
  const before = box.children.filter((found) => found.y < row.y);
  const after = box.children
    .filter((found) => found.y >= end - 0.001)
    .map((found) => ({ ...found, y: found.y - shift }));
  const later: TableBox = {
    ...box,
    height: box.height - shift,
    children: [{ ...tail, y: 0 }, ...after],
    breaks: [],
  };
  later.breaks = [
    ...insideBreaks(
      later.children.slice(0, 1),
      box.repeat,
      roomForRows(ctx, box),
      opportunity.cost,
    ),
    ...box.breaks
      .filter((found) => found.at >= end - 0.001)
      .map((found) => ({ ...found, at: found.at - shift })),
  ].sort((a, b) => a.at - b.at);
  return [
    {
      ...box,
      height: at,
      children: [...before, { ...head }],
      breaks: box.breaks.filter((found) => found.at > 0.001 && found.at < at),
    },
    later,
  ];
}
