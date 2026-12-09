import type { BreakOpportunity, LayoutContext } from '@pageloom/engine';
import { type BreakRows, breakRow, type TableBox } from './layout';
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
  const parts = withGroupHeading(box, divide(box, opportunity, ctx));
  const rows = box.content?.atBreak;
  return rows ? withBreakRows(box, parts, rows, ctx) : parts;
}

/** A group that goes on over a break shows its heading again over the part below. */
function withGroupHeading(box: TableBox, [head, tail]: [TableBox, TableBox]): [TableBox, TableBox] {
  const groups = box.content?.groupOf;
  const first = tail.children[0];
  const heading = first && groups?.[first.id];
  const shown = heading && box.children.find((row) => row.id === heading);
  if (!shown) return [head, tail];
  const down = shown.height;
  return [
    head,
    {
      ...tail,
      height: tail.height + down,
      children: [{ ...shown, y: 0 }, ...tail.children.map((row) => ({ ...row, y: row.y + down }))],
      breaks: tail.breaks.map((found) => ({ ...found, at: found.at + down })),
    },
  ];
}

/**
 * The rows a break adds: under the part above, its carried total or note and the footer row; over
 * the part below, under its repeated header, its brought total or note (adr/0074).
 */
function withBreakRows(
  box: TableBox,
  [head, tail]: [TableBox, TableBox],
  rows: BreakRows,
  ctx: LayoutContext,
): [TableBox, TableBox] {
  const { carry } = rows;
  // The total of the rows the part above ends with; a divided row counts in its last part.
  let total = carry && (box.content?.before ?? carry.before);
  if (carry) {
    const divided = new Set(tail.children.map((row) => row.id));
    for (const row of head.children) {
      const through = carry.through[row.id];
      if (through !== undefined && !divided.has(row.id)) total = through;
    }
  }
  const footer = rows.footer && box.children.find((row) => row.id === rows.footer);
  const below = [
    breakRow(rows, 'bottom', total, ctx, box.source.blockId, box.width),
    footer,
  ].filter((row): row is TableBox => row !== undefined);
  let y = head.height;
  const closed = below.map((row) => {
    const placed = { ...row, y };
    y += row.height;
    return placed;
  });
  const above = breakRow(rows, 'top', total, ctx, box.source.blockId, box.width);
  const down = above?.height ?? 0;
  return [
    { ...head, height: y, children: [...head.children, ...closed] },
    {
      ...tail,
      height: tail.height + down,
      children: [
        ...(above ? [above] : []),
        ...tail.children.map((row) => ({ ...row, y: row.y + down })),
      ],
      breaks: tail.breaks.map((found) => ({ ...found, at: found.at + down })),
      ...(total !== undefined && { content: { ...box.content, header: false, before: total } }),
    },
  ];
}

/** Divides a table between two rows, or inside a row taller than a page (adr/0073). */
function divide(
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
