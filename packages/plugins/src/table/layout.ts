import type { Run } from '@pageloom/core';
import type { LayoutBox, LayoutContext, LineBox } from '@pageloom/engine';
import { textContent } from '../shared/runs';
import { bodyRows, hasHeader, type TableBlock } from './data';
import { columnWidths } from './widths';

/** Space between a cell's border and its text. */
export const PADDING = 4;

export interface CellContent {
  header: boolean;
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
  const widths = columnWidths(block.columns, width, block.id);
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

  const row = (id: string, y: number, cells: Run[][], header: boolean): TableBox => {
    let x = 0;
    // A row of empty cells is one line high, measured with a space that takes room.
    let height = ctx.text.layout(
      { runs: [{ text: '\u00a0', style: ctx.style }], style: ctx.style },
      Number.MAX_SAFE_INTEGER,
    ).height;
    const children = cells.map((runs, i) => {
      const column = block.columns[i];
      const own = widths[i] as number;
      const align = column?.align;
      const style =
        align && align !== 'stretch' ? ctx.resolveStyle({ align }, ctx.style) : ctx.style;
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
        content: { header },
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
  const add = (id: string, cells: Run[][], header = false) => {
    const next = row(id, height, cells, header);
    rows.push(next);
    height += next.height;
  };

  const body = bodyRows(block, ctx.values);
  const hidden = body.length === 0 && block.whenEmpty === 'hide';
  const header = !hidden && hasHeader(block);
  if (header) {
    add(
      `${block.id}.h`,
      block.columns.map((column) => column.header ?? []),
      true,
    );
  }
  for (const [i, cells] of body.entries()) add(`${block.id}.r${i}`, cells);
  if (body.length === 0 && !hidden) {
    add(
      `${block.id}.empty`,
      block.columns.map(() => []),
    );
  }

  const [first] = rows;
  const repeats = block.repeatHeaderRows !== false;
  // A header that appears once is not one of the rows a page must keep.
  if (header && first && !repeats) first.kind = 'block';
  // No break between the header and the first row under it.
  const breaks = rows
    .slice(header ? 2 : 1)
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
