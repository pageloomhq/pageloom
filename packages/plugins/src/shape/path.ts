// The outline of each kind of shape in a frame whose top left is at `x`, `y`.
import type { PathSegment } from '@pageloom/display-list';

export type ShapeKind = 'line' | 'rect' | 'ellipse';

// How far along the tangent a curve's control point stands to make a quarter of a circle.
const QUARTER = 0.5522847498307936;

function ellipse(x: number, y: number, width: number, height: number): PathSegment[] {
  const [rx, ry] = [width / 2, height / 2];
  const [cx, cy] = [x + rx, y + ry];
  const [dx, dy] = [rx * QUARTER, ry * QUARTER];
  return [
    ['M', cx + rx, cy],
    ['C', cx + rx, cy + dy, cx + dx, cy + ry, cx, cy + ry],
    ['C', cx - dx, cy + ry, cx - rx, cy + dy, cx - rx, cy],
    ['C', cx - rx, cy - dy, cx - dx, cy - ry, cx, cy - ry],
    ['C', cx + dx, cy - ry, cx + rx, cy - dy, cx + rx, cy],
    ['Z'],
  ];
}

export function outline(
  kind: ShapeKind,
  x: number,
  y: number,
  width: number,
  height: number,
): PathSegment[] {
  if (kind === 'ellipse') return ellipse(x, y, width, height);
  if (kind === 'line') {
    return [
      ['M', x, y],
      ['L', x + width, y + height],
    ];
  }
  return [
    ['M', x, y],
    ['L', x + width, y],
    ['L', x + width, y + height],
    ['L', x, y + height],
    ['Z'],
  ];
}
