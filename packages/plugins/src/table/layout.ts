import type { Align, Paint, Run, Side, Stroke } from '@pageloom/core';
import type { LayoutBox, LayoutContext, LineBox, ResolvedStyle } from '@pageloom/engine';
import type { Range } from '../shared/columns';
import { textContent } from '../shared/runs';
import { addsAtBreaks, breakLabels, carriedColumn, runningTotals } from './carry';
import { type TableBlock, withColumns } from './data';
import { columnRange, tableRows } from './measure';
import { insideBreaks } from './split';
import { PADDING, splitCost, staticLayout, staticRanges } from './static';
import { tableWidths } from './widths';

export { PADDING };

export interface CellContent {
  /** A header cell, shaded unless it has a background. */
  header: boolean;
  /** A cell of the footer row, shaded as the header is. */
  footer?: boolean;
  background?: Paint;
  /**
   * Each side, where a border is set on the cell or its neighbour (adr/0072): the cell's own line,
   * `null` where the neighbour draws its own instead, or absent for the usual line. Without it, the
   * cell is outlined as every other.
   */
  edges?: Partial<Record<Side, Stroke | null>>;
  /** On the table's own box: the rows it adds at each break (adr/0074). */
  atBreak?: BreakRows;
  /** On a later part of the table's box: the total of the rows before it. */
  before?: string;
  /** On the table's own box: the ID of the heading of the group each body or subtotal row is in. */
  groupOf?: Record<string, string>;
}

/** What a bound table needs to set the rows it adds at a break. */
export interface BreakRows {
  widths: number[];
  /** The carried column, its alignment, and the total through each body row by the row's ID. */
  carry?: { column: number; align?: Align; through: Record<string, string>; before: string };
  top: Run[];
  bottom: Run[];
  /** The ID of the footer row, which closes every part. */
  footer?: string;
  /** The height of the rows a break adds above and below it, together. */
  around?: number;
}

export type TableBox = LayoutBox<CellContent>;

/** A cell of a row of text: its runs, where it stands and what it is drawn as. */
export interface TextCell {
  runs: Run[];
  x: number;
  width: number;
  align?: Align;
  tag: NonNullable<LayoutBox['tag']>;
  content: CellContent;
}

/** A row of cells of text, each set in its width, as high as its highest cell. */
export function textRow(
  ctx: LayoutContext,
  blockId: string,
  id: string,
  y: number,
  width: number,
  cells: readonly TextCell[],
  rowStyle: ResolvedStyle,
): TableBox {
  const source = { blockId, path: blockId };
  // A row of empty cells is one line high, measured with a space that takes room.
  let height = ctx.text.layout(
    { runs: [{ text: '\u00a0', style: rowStyle }], style: rowStyle },
    Number.MAX_SAFE_INTEGER,
  ).height;
  const children = cells.map(({ runs, x, width: own, align, tag, content }, i): TableBox => {
    const style = align && align !== 'stretch' ? ctx.resolveStyle({ align }, rowStyle) : rowStyle;
    const text = ctx.text.layout(
      textContent(runs, style, ctx, blockId),
      Math.max(0, own - 2 * PADDING),
    );
    height = Math.max(height, text.height);
    return {
      id: `${id}.c${i}`,
      type: 'table',
      kind: 'cell',
      tag,
      x,
      y: 0,
      width: own,
      height: 0,
      children: [],
      lines: text.lines.map(shifted),
      breaks: [],
      keep: {},
      source,
      content,
    };
  });
  height += 2 * PADDING;
  return {
    id,
    type: 'table',
    kind: 'row',
    tag: { role: 'TR' },
    x: 0,
    y,
    width,
    height,
    // Every cell is as high as the row.
    children: children.map((cell) => ({ ...cell, height })),
    breaks: [],
    keep: {},
    source,
  };
}

const moved = (strokes: NonNullable<LineBox['leaders']>) =>
  strokes.map((drawn) => ({ ...drawn, x: drawn.x + PADDING }));

const shifted = ({
  runs,
  leaders,
  decorations,
  highlights,
  links,
  images,
  y,
  ...line
}: LineBox): LineBox => ({
  ...line,
  y: y + PADDING,
  ...(images && { images: images.map((image) => ({ ...image, x: image.x + PADDING })) }),
  runs: runs.map((run) => ({ ...run, x: run.x.map((value) => value + PADDING) })),
  ...(leaders && { leaders: moved(leaders) }),
  ...(decorations && { decorations: moved(decorations) }),
  ...(highlights && { highlights: moved(highlights) }),
  ...(links && {
    links: links.map(({ rect, target }) => ({ rect: { ...rect, x: rect.x + PADDING }, target })),
  }),
});

export function layout(given: TableBlock, ctx: LayoutContext, width: number): TableBox {
  const block = withColumns(given, ctx.values);
  if (block.rows !== undefined) {
    const range = staticRanges(block, ctx);
    const known = new Map<number, Range>();
    const cached = (column: number) => {
      let found = known.get(column);
      if (!found) {
        found = range(column);
        known.set(column, found);
      }
      return found;
    };
    return staticLayout(block, ctx, width, tableWidths(block.columns, width, cached, block.id));
  }
  const found = tableRows(block, ctx);
  const ranges = new Map<number, Range>();
  const range = (column: number) => {
    let known = ranges.get(column);
    if (!known) {
      known = columnRange(block, found, ctx, column);
      ranges.set(column, known);
    }
    return known;
  };
  const widths = tableWidths(block.columns, width, range, block.id);
  const source = { blockId: block.id, path: block.id };
  const box = (id: string, kind: 'block' | 'row' | 'cell', y: number): TableBox => ({
    id,
    type: 'table',
    kind,
    x: 0,
    y,
    width,
    height: 0,
    children: [],
    breaks: [],
    keep: {},
    source,
  });

  const lefts = widths.map((_, i) => widths.slice(0, i).reduce((sum, own) => sum + own, 0));
  const row = (
    id: string,
    y: number,
    cells: Run[][],
    header: boolean,
    rowStyle: ResolvedStyle,
    footer = false,
  ): TableBox =>
    textRow(
      ctx,
      block.id,
      id,
      y,
      width,
      cells.map((runs, i) => {
        const heads = block.headerColumn === true && i === 0;
        return {
          runs,
          x: lefts[i] as number,
          width: widths[i] as number,
          ...(block.columns[i]?.align && { align: block.columns[i]?.align }),
          // A header cell heads its column; a cell of the header column heads its row.
          tag: header
            ? { role: 'TH', scope: 'Column' }
            : heads
              ? { role: 'TH', scope: 'Row' }
              : { role: 'TD' },
          content: { header: header || heads, ...(footer && { footer }) },
        };
      }),
      rowStyle,
    );

  const rows: TableBox[] = [];
  const groupOf: Record<string, string> = {};
  let height = 0;
  let body = 0;
  let groups = 0;
  let sums = 0;
  let heading: string | undefined;
  for (const { cells, style, kind } of found.rows) {
    const id =
      kind === 'header'
        ? `${block.id}.h`
        : kind === 'body'
          ? `${block.id}.r${body++}`
          : kind === 'group'
            ? `${block.id}.g${groups++}`
            : kind === 'subtotal'
              ? `${block.id}.s${sums++}`
              : kind === 'empty'
                ? `${block.id}.empty`
                : `${block.id}.f`;
    if (kind === 'group') heading = id;
    else if (heading && (kind === 'body' || kind === 'subtotal')) groupOf[id] = heading;
    const next =
      kind === 'group'
        ? headingRow(ctx, block.id, id, height, width, cells[0] ?? [], style)
        : row(
            id,
            height,
            cells,
            kind === 'header',
            style,
            kind === 'footer' || kind === 'subtotal',
          );
    rows.push(next);
    height += next.height;
  }
  const header = found.rows[0]?.kind === 'header';
  const footer = found.rows.at(-1)?.kind === 'footer';

  const [first] = rows;
  const repeats = block.repeatHeaderRows !== false;
  // A header that appears once is not one of the rows a page must keep.
  if (header && first && !repeats) first.kind = 'block';
  // No break between the header and the first row under it, or above the footer row.
  // A group's heading stays with its first row, and its subtotal with its last (adr/0075).
  const between = rows
    .map((next, i) => ({ next, i }))
    .slice(header ? 2 : 1, footer ? -1 : undefined)
    .filter(({ i }) => found.rows[i]?.kind !== 'subtotal' && found.rows[i - 1]?.kind !== 'group')
    .map(({ next }) => ({ at: next.y, cost: 0, kind: 'between-rows' as const }));
  const repeat = header && first && repeats ? [first] : undefined;
  const atBreak = addsAtBreaks(block)
    ? breakRowsOf(block, ctx, widths, footer ? rows.at(-1)?.id : undefined)
    : undefined;
  // The rows a break adds, set with the longest total they may show, for the room they take.
  const longest =
    atBreak?.carry &&
    Object.values(atBreak.carry.through).reduce(
      (most, text) => (text.length > most.length ? text : most),
      atBreak.carry.before,
    );
  const set = (side: 'top' | 'bottom') =>
    atBreak ? (breakRow(atBreak, side, longest, ctx, block.id, width)?.height ?? 0) : 0;
  const footerRow = atBreak?.footer ? rows.at(-1) : undefined;
  const breakFoot = set('bottom') + (footerRow?.height ?? 0);
  if (atBreak) atBreak.around = breakFoot + set('top');
  // A row divides only if no page holds it with the rows repeated and added around it.
  const room =
    ctx.pageRoom === undefined
      ? undefined
      : ctx.pageRoom - (repeat?.[0]?.height ?? 0) - (atBreak?.around ?? 0);
  const breaks = [...between, ...insideBreaks(rows, repeat, room, splitCost(block))].sort(
    (a, b) => a.at - b.at,
  );
  return {
    ...box(block.id, 'block', 0),
    height,
    children: rows,
    breaks,
    ...((atBreak || heading) && {
      content: {
        header: false,
        ...(atBreak && { atBreak }),
        ...(heading && { groupOf }),
      },
    }),
    ...(atBreak && { breakFoot }),
    ...(repeat && { repeat }),
    keep: {
      minRowsTop: block.minRowsTop ?? 2,
      minRowsBottom: block.minRowsBottom ?? 2,
    },
  };
}

/** A group's heading: its runs in one cell across the table, shaded as a footer row is. */
function headingRow(
  ctx: LayoutContext,
  blockId: string,
  id: string,
  y: number,
  width: number,
  runs: Run[],
  style: ResolvedStyle,
): TableBox {
  const tag = { role: 'TH' as const, scope: 'Row' as const };
  const content = { header: false, footer: true };
  return textRow(ctx, blockId, id, y, width, [{ runs, x: 0, width, tag, content }], style);
}

/** What the rows a bound table adds at its breaks are set from. */
function breakRowsOf(
  block: TableBlock,
  ctx: LayoutContext,
  widths: number[],
  footer: string | undefined,
): BreakRows {
  const column = carriedColumn(block);
  const totals = runningTotals(block, ctx.values);
  const { top, bottom } = breakLabels(block);
  const carry =
    column !== undefined && totals
      ? {
          column,
          ...(block.columns[column]?.align && { align: block.columns[column]?.align }),
          before: totals[0] as string,
          through: Object.fromEntries(
            totals.slice(1).map((total, i) => [`${block.id}.r${i}`, total]),
          ),
        }
      : undefined;
  return {
    widths,
    ...(carry && { carry }),
    top,
    bottom,
    ...(block.footer === 'everyPage' && footer && { footer }),
  };
}

/**
 * The row a break adds above or below it: a label across the other columns and the total in its
 * own, or a note across the table. None if there is nothing to show.
 */
export function breakRow(
  rows: BreakRows,
  side: 'top' | 'bottom',
  total: string | undefined,
  ctx: LayoutContext,
  blockId: string,
  width: number,
): TableBox | undefined {
  const label = rows[side];
  const { widths, carry } = rows;
  const id = `${blockId}.${side === 'top' ? 'bf' : 'cf'}`;
  const content = { header: false, footer: true };
  const tag = { role: 'TD' as const };
  if (!carry) {
    if (label.length === 0) return undefined;
    return {
      ...textRow(
        ctx,
        blockId,
        id,
        0,
        width,
        [{ runs: label, x: 0, width, tag, content }],
        ctx.style,
      ),
      kind: 'block',
    };
  }
  const lefts = widths.map((_, i) => widths.slice(0, i).reduce((sum, own) => sum + own, 0));
  const { column } = carry;
  const at = (i: number) => lefts[i] as number;
  const span = (from: number, to: number) =>
    widths.slice(from, to).reduce((sum, own) => sum + own, 0);
  const totalCell = {
    runs: total === undefined ? [] : [{ r: 'text' as const, text: total }],
    x: at(column),
    width: widths[column] as number,
    ...(carry.align && { align: carry.align }),
    tag,
    content,
  };
  const cells =
    column > 0
      ? [
          { runs: label, x: 0, width: span(0, column), tag, content },
          totalCell,
          ...widths
            .slice(column + 1)
            .map((own, i) => ({ runs: [], x: at(column + 1 + i), width: own, tag, content })),
        ]
      : [totalCell, { runs: label, x: at(1), width: span(1, widths.length), tag, content }];
  return { ...textRow(ctx, blockId, id, 0, width, cells, ctx.style), kind: 'block' };
}
