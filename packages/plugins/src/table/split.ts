// Dividing a table row taller than a page between the lines of its cells (adr/0073).
import type { BreakOpportunity, LayoutBox, LayoutContext, LineBox } from '@pageloom/engine';
import type { TableBox } from './layout';
import { PADDING } from './static';

// Positions are sums of fractions, which need not add up exactly.
const SLACK = 0.001;

const bottomOf = (items: readonly { y: number; height: number }[]) =>
  items.reduce((most, item) => Math.max(most, item.y + item.height), 0);

const repeatHeight = (rows: readonly LayoutBox[] = []) => bottomOf(rows);

/** The room a row has on a page of its own, under the rows repeated there; none in a header or footer. */
export function roomForRows(ctx: LayoutContext, box: TableBox): number | undefined {
  if (ctx.pageRoom === undefined) return undefined;
  return ctx.pageRoom - repeatHeight(box.repeat) - (box.content?.atBreak?.around ?? 0);
}

/**
 * Where the content of a cell may end above a cut, from the cell's top: after each line but the
 * last, or after each block but the last and at the breaks within each block.
 */
function cellEnds(cell: LayoutBox): number[] {
  const { lines = [], children } = cell;
  if (lines.length > 0) return lines.slice(0, -1).map((line) => line.y + line.height);
  const last = children.findLastIndex((child) => child.height > 0);
  return children.flatMap((child, i) => [
    ...child.breaks
      .filter(({ at }) => at > SLACK && at < child.height - SLACK)
      .map(({ at }) => child.y + at),
    ...(i < last && child.height > 0 ? [child.y + child.height] : []),
  ]);
}

const contentEnd = (cell: LayoutBox) =>
  Math.max(bottomOf(cell.lines ?? []), bottomOf(cell.children));

/** Where a row may divide, from its top: at the end of a cell's content, if another has more below. */
function rowCuts(row: LayoutBox): number[] {
  const ends = new Set(row.children.flatMap(cellEnds));
  const cuts = [...ends].map((end) => end + PADDING).sort((a, b) => a - b);
  return cuts.filter(
    (cut) =>
      cut < row.height - SLACK &&
      row.children.some((cell) => contentEnd(cell) > cut - PADDING + SLACK),
  );
}

/** Whether a row stands alone: no merged cell reaches into it or out of it. */
function alone(rows: readonly LayoutBox[]): (row: LayoutBox) => boolean {
  const joined = new Set<string>();
  let reach = 0;
  for (const row of rows) {
    if (reach > row.y + SLACK) joined.add(row.id);
    for (const cell of row.children) {
      if (cell.height > row.height + SLACK) joined.add(row.id);
      reach = Math.max(reach, row.y + cell.height);
    }
  }
  return (row) => !joined.has(row.id);
}

/**
 * The breaks inside each row that no page holds whole, standing alone and not repeated. A row a
 * page holds moves to the next page whole instead.
 */
export function insideBreaks(
  rows: readonly LayoutBox[],
  repeated: readonly LayoutBox[] | undefined,
  room: number | undefined,
  cost: number,
): BreakOpportunity[] {
  if (room === undefined) return [];
  const ids = new Set(repeated?.map((row) => row.id));
  const free = alone(rows);
  return rows.flatMap((row) =>
    row.height > room + SLACK && !ids.has(row.id) && free(row)
      ? rowCuts(row).map((cut) => ({ at: row.y + cut, cost, kind: 'inside-row' as const }))
      : [],
  );
}

/** Whether a row may be divided, so that its cells' content stays at the top. */
export const dividesRow = (height: number, room: number | undefined) =>
  room !== undefined && height > room + SLACK;

/** A nested box's later part, with the rows it repeats at its top. */
function withRepeat(box: LayoutBox): LayoutBox {
  const { repeat } = box;
  if (!repeat || repeat.length === 0) return box;
  const shift = repeatHeight(repeat);
  return {
    ...box,
    height: box.height + shift,
    children: [...repeat, ...box.children.map((child) => ({ ...child, y: child.y + shift }))],
    breaks: box.breaks.map((found) => ({ ...found, at: found.at + shift })),
  };
}

/** A cell's content above and below a cut, each from the cell's top. */
function splitCell(
  cell: LayoutBox,
  cut: number,
  ctx: LayoutContext,
): { head: LayoutBox; tail: LayoutBox; end: number } {
  const limit = cut - PADDING;
  const { lines = [] } = cell;
  if (lines.length > 0) {
    const kept = lines.filter((line) => line.y + line.height <= limit + SLACK);
    const rest = lines.slice(kept.length);
    const shift = (rest[0]?.y ?? PADDING) - PADDING;
    const moved = rest.map((line): LineBox => ({ ...line, y: line.y - shift }));
    return {
      head: { ...cell, lines: kept },
      tail: { ...cell, lines: moved },
      end: bottomOf(moved),
    };
  }
  const above: LayoutBox[] = [];
  const below: LayoutBox[] = [];
  for (const child of cell.children) {
    if (below.length > 0 || child.y + child.height <= limit + SLACK) {
      (below.length > 0 ? below : above).push(child);
      continue;
    }
    let found: BreakOpportunity | undefined;
    for (const opportunity of child.breaks) {
      const { at } = opportunity;
      if (at > SLACK && at < child.height - SLACK && child.y + at <= limit + SLACK) {
        if (!found || at > found.at) found = opportunity;
      }
    }
    if (!found) {
      below.push(child);
      continue;
    }
    const [head, tail] = ctx.split(child, found);
    above.push({ ...head, x: child.x, y: child.y });
    below.push({ ...withRepeat(tail), x: child.x, y: child.y + found.at });
  }
  const shift = (below[0]?.y ?? PADDING) - PADDING;
  const moved = below.map((child) => ({ ...child, y: child.y - shift }));
  return {
    head: { ...cell, children: above },
    tail: { ...cell, children: moved },
    end: bottomOf(moved),
  };
}

/** Divides a row at a cut: each cell at its own last break above it. */
export function splitRow(row: LayoutBox, cut: number, ctx: LayoutContext): [LayoutBox, LayoutBox] {
  const parts = row.children.map((cell) => splitCell(cell, cut, ctx));
  const height = Math.max(2 * PADDING, ...parts.map(({ end }) => end + PADDING));
  return [
    {
      ...row,
      height: cut,
      children: parts.map(({ head }) => ({ ...head, height: cut })),
    },
    {
      ...row,
      height,
      children: parts.map(({ tail }) => ({ ...tail, height })),
    },
  ];
}
