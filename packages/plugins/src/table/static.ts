// A table of fixed rows, whose cells hold blocks and may be merged (adr/0072).
import type { Side, Stroke, TableCell } from '@pageloom/core';
import {
  type LayoutBox,
  type LayoutContext,
  type MeasureContext,
  renderError,
} from '@pageloom/engine';
import type { Range } from '../shared/columns';
import type { TableBlock } from './data';
import type { CellContent } from './layout';
import { dividesRow, insideBreaks } from './split';

/** Space between a cell's border and what it holds. */
export const PADDING = 4;

/** A cell of a static table that is not covered by a merge, and where it stands. */
export interface PlacedCell {
  cell: TableCell;
  row: number;
  column: number;
  rowspan: number;
  colspan: number;
}

/** A path within the table and what is wrong there. */
export interface GridProblem {
  path: string;
  detail: string;
}

/**
 * What a break inside a row costs: with `allowRowSplit` off, a row taller than a page moves to a page
 * of its own before it divides (adr/0073).
 */
export const splitCost = ({ allowRowSplit = true }: TableBlock) => (allowRowSplit ? 0 : 1);

/** How many of a static table's rows are header rows. */
export const staticHeaderRows = ({ rows = [], headerRows = 1 }: TableBlock) =>
  Math.min(headerRows, rows.length);

/**
 * The cells of a static table, row by row, and what is wrong with its merges: every row has a place
 * for each column, a merge stays inside the table and its header, and exactly the places it covers
 * are `null`.
 */
export function gridOf(block: TableBlock): { cells: PlacedCell[]; problems: GridProblem[] } {
  const { rows = [], columns, id } = block;
  const headers = staticHeaderRows(block);
  const covered = rows.map(() => columns.map(() => false));
  const cells: PlacedCell[] = [];
  const problems: GridProblem[] = [];
  rows.forEach((row, r) => {
    if (row.length !== columns.length) {
      const detail = `A row has ${row.length} places for ${columns.length} columns.`;
      problems.push({ path: `${id}.rows[${r}]`, detail });
      return;
    }
    row.forEach((cell, c) => {
      const path = `${id}.rows[${r}][${c}]`;
      if (cell === null) {
        if (!covered[r]?.[c]) problems.push({ path, detail: 'No merge covers this place.' });
        return;
      }
      if (covered[r]?.[c]) {
        problems.push({ path, detail: 'A merge covers this place: it must be null.' });
        return;
      }
      const { rowspan = 1, colspan = 1 } = cell;
      const last = r + rowspan - 1;
      if (c + colspan > columns.length || last >= rows.length) {
        problems.push({ path, detail: 'The merge reaches past the table.' });
        return;
      }
      // Header rows repeat on later pages, so a merge does not join them to the rows under them.
      if (r < headers && last >= headers) {
        problems.push({ path, detail: 'The merge joins header rows to the rows under them.' });
        return;
      }
      for (let i = r; i <= last; i++) {
        for (let j = c; j < c + colspan; j++) if (i !== r || j !== c) covered[i]![j] = true;
      }
      cells.push({ cell, row: r, column: c, rowspan, colspan });
    });
  });
  return { cells, problems };
}

function checkedGrid(block: TableBlock): PlacedCell[] {
  const { cells, problems } = gridOf(block);
  const [first] = problems;
  if (first) throw renderError('render.unsupported', first.path, first.detail);
  return cells;
}

/** The narrowest and widest a column's cells of one column may be set, padding included. */
export function staticRanges(block: TableBlock, ctx: MeasureContext): (column: number) => Range {
  const cells = checkedGrid(block);
  return (column) => {
    let min = 0;
    let max = 0;
    // A merged cell spans columns whose widths come from the others.
    for (const { cell } of cells.filter(
      (placed) => placed.column === column && placed.colspan === 1,
    )) {
      const size = ctx.measureChildren(cell.blocks, { maxWidth: Number.MAX_SAFE_INTEGER });
      min = Math.max(min, size.min);
      max = Math.max(max, size.max);
    }
    return { min: min + 2 * PADDING, max: max + 2 * PADDING };
  };
}

const SIDES: readonly Side[] = ['top', 'right', 'bottom', 'left'];
const OPPOSITE: Record<Side, Side> = { top: 'bottom', right: 'left', bottom: 'top', left: 'right' };

/** For each cell, the cells on each side of it. */
function neighboursOf(cells: readonly PlacedCell[], rows: number, columns: number) {
  const owner: (number | undefined)[][] = Array.from({ length: rows }, () =>
    Array.from({ length: columns }, () => undefined),
  );
  cells.forEach(({ row, column, rowspan, colspan }, at) => {
    for (let i = row; i < row + rowspan; i++) {
      for (let j = column; j < column + colspan; j++) owner[i]![j] = at;
    }
  });
  const at = (i: number, j: number) => owner[i]?.[j];
  return ({ row, column, rowspan, colspan }: PlacedCell): Record<Side, Set<number>> => {
    const sides: Record<Side, Set<number>> = {
      top: new Set(),
      right: new Set(),
      bottom: new Set(),
      left: new Set(),
    };
    const add = (side: Side, found: number | undefined) => {
      if (found !== undefined) sides[side].add(found);
    };
    for (let j = column; j < column + colspan; j++) {
      add('top', at(row - 1, j));
      add('bottom', at(row + rowspan, j));
    }
    for (let i = row; i < row + rowspan; i++) {
      add('left', at(i, column - 1));
      add('right', at(i, column + colspan));
    }
    return sides;
  };
}

/** The sides of each cell, collapsed: a border set on a cell wins over its neighbour's usual line. */
function edgesOf(cells: readonly PlacedCell[], rows: number, columns: number) {
  const around = neighboursOf(cells, rows, columns);
  return cells.map((placed) => {
    const own = placed.cell.borders ?? {};
    const near = around(placed);
    const edges: Partial<Record<Side, Stroke | null>> = {};
    let set = false;
    for (const side of SIDES) {
      const stroke = own[side];
      if (stroke) {
        edges[side] = stroke;
        set = true;
      } else if ([...near[side]].some((other) => cells[other]?.cell.borders?.[OPPOSITE[side]])) {
        edges[side] = null;
        set = true;
      }
    }
    return set ? edges : undefined;
  });
}

type StaticBox = LayoutBox<CellContent>;

/**
 * The rows of a static table, each as high as its highest cell; a merged cell that needs more
 * makes the last of its rows higher. Breaks fall only between rows that no merge joins.
 */
export function staticLayout(
  block: TableBlock,
  ctx: LayoutContext,
  width: number,
  widths: readonly number[],
): StaticBox {
  const { rows = [], rowHeights = [], headerColumn = false } = block;
  const cells = checkedGrid(block);
  const headers = staticHeaderRows(block);
  const lefts: number[] = [];
  widths.reduce((x, own, i) => {
    lefts[i] = x;
    return x + own;
  }, 0);
  const spanWidth = ({ column, colspan }: PlacedCell) =>
    widths.slice(column, column + colspan).reduce((sum, own) => sum + own, 0);

  // Each cell's blocks one under another, inside its padding.
  const laid = cells.map((placed) => {
    const inner = Math.max(0, spanWidth(placed) - 2 * PADDING);
    let height = 0;
    const boxes =
      inner > 0
        ? ctx.layoutChildren(placed.cell.blocks, inner).map((box) => {
            const at = { ...box, x: PADDING, y: PADDING + height };
            height += box.height;
            return at;
          })
        : [];
    return { boxes, height: height + 2 * PADDING };
  });

  // A row of empty cells is one line high, measured with a space that takes room.
  const empty =
    ctx.text.layout(
      { runs: [{ text: ' ', style: ctx.style }], style: ctx.style },
      Number.MAX_SAFE_INTEGER,
    ).height +
    2 * PADDING;
  const heights = rows.map((_, r) => {
    const set = rowHeights[r];
    if (set?.mode === 'exact') return set.value ?? 0;
    const own = cells.flatMap((placed, at) =>
      placed.row === r && placed.rowspan === 1 ? [laid[at]?.height ?? 0] : [],
    );
    const tallest = own.length > 0 ? Math.max(...own) : empty;
    return set?.mode === 'min' ? Math.max(tallest, set.value ?? 0) : tallest;
  });
  const tooTall = (r: number) =>
    renderError(
      'render.unsupported',
      `${block.id}.rows[${r}]`,
      'Its content is taller than its exact height.',
    );
  cells.forEach((placed, at) => {
    const needed = laid[at]?.height ?? 0;
    const last = placed.row + placed.rowspan - 1;
    const has = heights.slice(placed.row, last + 1).reduce((sum, own) => sum + own, 0);
    if (needed <= has + 0.001) return;
    if (rowHeights[last]?.mode === 'exact') throw tooTall(placed.rowspan === 1 ? placed.row : last);
    heights[last] = (heights[last] ?? 0) + needed - has;
  });

  const repeats = headers > 0 && block.repeatHeaderRows !== false;
  const headerHeight = repeats ? heights.slice(0, headers).reduce((sum, own) => sum + own, 0) : 0;
  const room = ctx.pageRoom === undefined ? undefined : ctx.pageRoom - headerHeight;
  const tops: number[] = [];
  heights.reduce((y, own, r) => {
    tops[r] = y;
    return y + own;
  }, 0);
  const height = heights.reduce((sum, own) => sum + own, 0);
  const source = { blockId: block.id, path: block.id };
  const edges = edgesOf(cells, rows.length, widths.length);

  const rowBoxes: StaticBox[] = rows.map((_, r) => {
    const header = r < headers;
    const children = cells.flatMap((placed, at): StaticBox[] => {
      if (placed.row !== r) return [];
      const { cell, column, rowspan } = placed;
      const tall = heights.slice(r, r + rowspan).reduce((sum, own) => sum + own, 0);
      const content = laid[at] ?? { boxes: [], height: 0 };
      // A row that divides keeps its cells' content at their tops.
      const free = dividesRow(tall, room) ? 0 : tall - content.height;
      const shift = cell.valign === 'middle' ? free / 2 : cell.valign === 'bottom' ? free : 0;
      const heads = header || (headerColumn && column === 0);
      const edge = edges[at];
      return [
        {
          id: `${block.id}.r${r}c${column}`,
          type: 'table',
          kind: 'cell',
          // A cell of a header row heads its column; one of the header column heads its row.
          tag: {
            ...(header
              ? { role: 'TH' as const, scope: 'Column' as const }
              : heads
                ? { role: 'TH' as const, scope: 'Row' as const }
                : { role: 'TD' as const }),
            // A cell that spans says so, so the rows of the table have the same columns (adr/0174).
            ...(placed.colspan > 1 && { colSpan: placed.colspan }),
            ...(placed.rowspan > 1 && { rowSpan: placed.rowspan }),
          },
          x: lefts[column] as number,
          y: 0,
          width: spanWidth(placed),
          height: tall,
          children: content.boxes.map((box) => ({ ...box, y: box.y + shift })),
          breaks: [],
          keep: {},
          source,
          content: {
            header: heads,
            ...(cell.background && { background: cell.background }),
            ...(edge && { edges: edge }),
          },
        },
      ];
    });
    return {
      id: `${block.id}.r${r}`,
      type: 'table',
      kind: header && block.repeatHeaderRows === false ? 'block' : 'row',
      tag: { role: 'TR' },
      x: 0,
      y: tops[r] as number,
      width,
      height: heights[r] as number,
      children,
      breaks: [],
      keep: {},
      source,
    };
  });

  // Where the rows joined by merges end: no break falls inside them.
  const joinedTo = rows.map((_, r) => r);
  for (const { row, rowspan } of cells) {
    joinedTo[row] = Math.max(joinedTo[row] as number, row + rowspan - 1);
  }
  let reach = -1;
  const breaks = rowBoxes.flatMap((next, r) => {
    const open = r > 0 && reach < r;
    reach = Math.max(reach, joinedTo[r] as number);
    // None between header rows, under them before the first row, or inside a merge.
    return open && r > headers ? [{ at: next.y, cost: 0, kind: 'between-rows' as const }] : [];
  });
  const repeat = repeats ? rowBoxes.slice(0, headers) : undefined;
  const inside = insideBreaks(rowBoxes, repeat, room, splitCost(block));
  return {
    id: block.id,
    type: 'table',
    kind: 'block',
    x: 0,
    y: 0,
    width,
    height,
    children: rowBoxes,
    breaks: [...breaks, ...inside].sort((a, b) => a.at - b.at),
    ...(repeat && { repeat }),
    keep: { minRowsTop: block.minRowsTop ?? 2, minRowsBottom: block.minRowsBottom ?? 2 },
    source,
  };
}
