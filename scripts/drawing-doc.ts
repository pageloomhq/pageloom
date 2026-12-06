// A page of the drawing commands that the golden pages do not use, for the canvas comparison.
import type { DisplayCommand, DisplayList, Paint } from '../packages/display-list/src/index';
import { shapeLine } from '../packages/engine/src/internal';
import { a4, loadFonts, rect } from './spike-scripts-doc';

const solid = (r: number, g: number, b: number): Paint => ({ kind: 'solid', color: [r, g, b] });
const INK = solid(0.1, 0.1, 0.1);
const BLUE = solid(0.15, 0.35, 0.75);

/** Two squares, one inside the other and drawn the same way round: only even-odd leaves a hole. */
const frame = (x: number, y: number, rule: 'nonzero' | 'evenodd'): DisplayCommand => ({
  op: 'path',
  path: {
    segments: [
      ['M', x, y],
      ['L', x + 80, y],
      ['L', x + 80, y + 80],
      ['L', x, y + 80],
      ['Z'],
      ['M', x + 20, y + 20],
      ['L', x + 60, y + 20],
      ['L', x + 60, y + 60],
      ['L', x + 20, y + 60],
      ['Z'],
    ],
    rule,
  },
  fill: solid(0.95, 0.75, 0.2),
  stroke: { paint: INK, width: 2 },
});

export function drawingPage(fonts: Uint8Array[]): DisplayList {
  const chain = loadFonts(fonts);
  const zigzag = (
    y: number,
    cap: 'butt' | 'round' | 'square',
    join: 'miter' | 'round' | 'bevel',
    dash: number[],
  ): DisplayCommand => ({
    op: 'path',
    path: {
      segments: [
        ['M', 72, y],
        ['L', 200, y + 40],
        ['L', 230, y],
        ['C', 300, y + 60, 400, y - 20, 500, y + 30],
      ],
    },
    stroke: { paint: BLUE, width: 8, cap, join, dash },
  });
  const text = shapeLine('Drawing: strokes, fills and holes', {
    fonts: chain,
    size: 18,
    x: 72,
    y: 90,
    color: INK,
  });
  return a4([
    ...text.runs.map((run): DisplayCommand => ({ op: 'text', run })),
    frame(72, 120, 'nonzero'),
    frame(200, 120, 'evenodd'),
    { op: 'save' },
    zigzag(240, 'butt', 'miter', []),
    zigzag(320, 'round', 'round', [18, 12]),
    { op: 'restore' },
    zigzag(400, 'square', 'bevel', [30, 14, 6]),
    rect(72, 480, 200, 20, [0.2, 0.6, 0.4]),
  ]);
}
