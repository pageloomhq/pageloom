// Where a picture stands and what of it shows (adr/0046).
import type { PathSegment, Rect } from '@pageloom/display-list';

export type Fit = 'contain' | 'cover' | 'stretch' | 'none';
type Edge = 'start' | 'center' | 'end';
export interface Alignment {
  x: Edge;
  y: Edge;
}

/** A pixel in points, at 96 to the inch. */
export const PIXEL = 72 / 96;

const SHARE: Record<Edge, number> = { start: 0, center: 0.5, end: 1 };

/** The picture of `natural` size in points, set in a frame as `fit` and `align` ask. */
export function inFrame(
  natural: { width: number; height: number },
  frame: { width: number; height: number },
  fit: Fit,
  align: Alignment,
): Rect {
  const across = frame.width / natural.width;
  const down = frame.height / natural.height;
  const scale =
    fit === 'contain' ? Math.min(across, down) : fit === 'cover' ? Math.max(across, down) : 1;
  const stretched = fit === 'stretch';
  const width = stretched ? frame.width : natural.width * scale;
  const height = stretched ? frame.height : natural.height * scale;
  return {
    // Adding nought turns the `-0` of a picture wider than its frame into `0`.
    x: (frame.width - width) * SHARE[align.x] + 0,
    y: (frame.height - height) * SHARE[align.y] + 0,
    width,
    height,
  };
}

/** In flow: at its own size, made smaller to fit the width and the page, and never larger. */
export function inFlow(
  natural: { width: number; height: number },
  width: number,
  room: number,
  align: Alignment,
): Rect {
  const scale = Math.max(0, Math.min(1, width / natural.width, room / natural.height));
  const shown = natural.width * scale;
  return {
    x: (width - shown) * SHARE[align.x],
    y: 0,
    width: shown,
    height: natural.height * scale,
  };
}

// How far along the tangent a curve's control point stands to make a quarter of a circle.
const QUARTER = 0.5522847498307936;

/** A rectangle whose corners are rounded by `radius`, which is at most half its shorter side. */
export function rounded({ x, y, width, height }: Rect, radius: number): PathSegment[] {
  const r = Math.max(0, Math.min(radius, width / 2, height / 2));
  const [right, bottom] = [x + width, y + height];
  if (r === 0) {
    return [['M', x, y], ['L', right, y], ['L', right, bottom], ['L', x, bottom], ['Z']];
  }
  const c = r * (1 - QUARTER);
  return [
    ['M', x + r, y],
    ['L', right - r, y],
    ['C', right - c, y, right, y + c, right, y + r],
    ['L', right, bottom - r],
    ['C', right, bottom - c, right - c, bottom, right - r, bottom],
    ['L', x + r, bottom],
    ['C', x + c, bottom, x, bottom - c, x, bottom - r],
    ['L', x, y + r],
    ['C', x, y + c, x + c, y, x + r, y],
    ['Z'],
  ];
}
