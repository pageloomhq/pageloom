import type { Run } from '@pageloom/core';
import type { LayoutBox, LayoutContext, LineBox, ResolvedStyle } from '@pageloom/engine';
import type { Range } from '../shared/columns';
import { textContent } from '../shared/runs';
import type { TableBlock } from './data';
import { columnRange, tableRows } from './measure';
import { tableWidths } from './widths';

/** Space between a cell's border and its text. */
export const PADDING = 4;

export interface CellContent {
  header: boolean;
  /** A cell of the footer row, shaded as the header is. */
  footer?: boolean;
}

export type TableBox = LayoutBox<CellContent>;

const moved = (strokes: NonNullable<LineBox['leaders']>) =>
  strokes.map((drawn) => ({ ...drawn, x: drawn.x + PADDING }));

const shifted = ({ runs, leaders, decorations, links, images, y, ...line }: LineBox): LineBox => ({
  ...line,
  y: y + PADDING,
  ...(images && { images: images.map((image) => ({ ...image, x: image.x + PADDING })) }),
  runs: runs.map((run) => ({ ...run, x: run.x.map((value) => value + PADDING) })),
  ...(leaders && { leaders: moved(leaders) }),
  ...(decorations && { decorations: moved(decorations) }),
  ...(links && {
    links: links.map(({ rect, target }) => ({ rect: { ...rect, x: rect.x + PADDING }, target })),
  }),
});

export function layout(block: TableBlock, ctx: LayoutContext, width: number): TableBox {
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

  const row = (
    id: string,
    y: number,
    cells: Run[][],
    header: boolean,
    rowStyle: ResolvedStyle,
    footer = false,
  ): TableBox => {
    let x = 0;
    // A row of empty cells is one line high, measured with a space that takes room.
    let height = ctx.text.layout(
      { runs: [{ text: '\u00a0', style: rowStyle }], style: rowStyle },
      Number.MAX_SAFE_INTEGER,
    ).height;
    const children = cells.map((runs, i) => {
      const column = block.columns[i];
      const own = widths[i] as number;
      const align = column?.align;
      const style = align && align !== 'stretch' ? ctx.resolveStyle({ align }, rowStyle) : rowStyle;
      const content = textContent(runs, style, ctx, block.id);
      const text = ctx.text.layout(content, Math.max(0, own - 2 * PADDING));
      height = Math.max(height, text.height);
      const cell: TableBox = {
        ...box(`${id}.c${i}`, 'cell', 0),
        // A header cell heads its column; it is not a row's heading.
        tag: header ? { role: 'TH', scope: 'Column' } : { role: 'TD' },
        x,
        width: own,
        lines: text.lines.map(shifted),
        content: { header, ...(footer && { footer }) },
      };
      x += own;
      return cell;
    });
    height += 2 * PADDING;
    return {
      ...box(id, 'row', y),
      tag: { role: 'TR' },
      height,
      // Every cell is as high as the row.
      children: children.map((cell) => ({ ...cell, height })),
    };
  };

  const rows: TableBox[] = [];
  let height = 0;
  let body = 0;
  for (const { cells, style, kind } of found.rows) {
    const id =
      kind === 'header'
        ? `${block.id}.h`
        : kind === 'body'
          ? `${block.id}.r${body++}`
          : kind === 'empty'
            ? `${block.id}.empty`
            : `${block.id}.f`;
    const next = row(id, height, cells, kind === 'header', style, kind === 'footer');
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
  const breaks = rows
    .slice(header ? 2 : 1, footer ? -1 : undefined)
    .map((next) => ({ at: next.y, cost: 0, kind: 'between-rows' as const }));
  return {
    ...box(block.id, 'block', 0),
    height,
    children: rows,
    breaks,
    ...(header && first && repeats && { repeat: [first] }),
    keep: {
      minRowsTop: block.minRowsTop ?? 2,
      minRowsBottom: block.minRowsBottom ?? 2,
    },
  };
}
