import type { Side } from '@pageloom/core';
import type { Color, PathData } from '@pageloom/display-list';
import type { DrawContext } from '@pageloom/engine';
import { drawnStroke, solid } from '../shared/container';
import type { TableBox } from './layout';

const HEADER_FILL: Color = [0.9, 0.92, 0.95];
const BORDER: Color = [0.6, 0.63, 0.68];
const BORDER_WIDTH = 0.5;

const usual = () => ({
  paint: { kind: 'solid' as const, color: [...BORDER] as Color },
  width: BORDER_WIDTH,
});

/** Each cell's background and border. Lines run along the cell's edges, shared with its neighbours. */
export function draw(
  { content, kind, width, height }: TableBox,
  { origin, emit }: DrawContext,
): void {
  // The table's own box carries what its breaks add, and draws nothing.
  if (!content || kind !== 'cell') return;
  const { x, y } = origin;
  // A new path each time: a command owns what it holds.
  const outline = (): PathData => ({
    segments: [
      ['M', x, y],
      ['L', x + width, y],
      ['L', x + width, y + height],
      ['L', x, y + height],
      ['Z'],
    ],
  });
  const fill = content.background
    ? solid(content.background)
    : (content.header || content.footer) && {
        kind: 'solid' as const,
        color: [...HEADER_FILL] as Color,
      };
  const { edges } = content;
  if (!edges) {
    emit({
      op: 'path',
      path: outline(),
      ...(fill && { fill }),
      stroke: usual(),
    });
    return;
  }
  if (fill) {
    emit({
      op: 'path',
      path: outline(),
      fill,
    });
  }
  const lines: Record<Side, [number, number, number, number]> = {
    top: [x, y, x + width, y],
    right: [x + width, y, x + width, y + height],
    bottom: [x, y + height, x + width, y + height],
    left: [x, y, x, y + height],
  };
  for (const side of ['top', 'right', 'bottom', 'left'] as const) {
    const own = edges[side];
    // `null`: the neighbour draws this edge with a border of its own.
    if (own === null) continue;
    const stroke = own ? drawnStroke(own) : usual();
    if (!(stroke.width > 0)) continue;
    const [x1, y1, x2, y2] = lines[side];
    emit({
      op: 'path',
      path: {
        segments: [
          ['M', x1, y1],
          ['L', x2, y2],
        ],
      },
      stroke,
    });
  }
}
