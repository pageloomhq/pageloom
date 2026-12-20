// What a page's display list paints where, for the design check (adr/0161): the transform, opacity and clip
// in force at each command, and the fills, pictures and pages that text may stand on.
import {
  type DisplayCommand,
  type DisplayList,
  type Matrix,
  type Paint,
  type PathData,
  type PathSegment,
  type Rect,
  toRgb,
} from '@pageloom/display-list';

export type Rgb = [number, number, number];
/** A colour with how much it covers, from 0 to 1. */
export type Rgba = [number, number, number, number];

/** Pixels of a picture, four bytes each (red, green, blue, alpha), row by row. */
export interface Pixels {
  width: number;
  height: number;
  data: ArrayLike<number>;
}

/** The decoded pixels of a picture by its asset ID, where the host has them. */
export type PixelSource = (assetId: string) => Pixels | undefined;

export interface Box {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

export interface State {
  ctm: Matrix;
  opacity: number;
  /** The clip on the page, as a bounding box; none where nothing is clipped. */
  clip?: Box;
}

/** Something painted that text may stand on. */
export type Layer =
  | {
      kind: 'fill';
      index: number;
      box: Box;
      inverse: Matrix;
      path: PathData;
      paint: Paint;
      opacity: number;
    }
  | {
      kind: 'image';
      index: number;
      box: Box;
      inverse: Matrix;
      assetId: string;
      rect: Rect;
      opacity: number;
    }
  /** A page of an uploaded PDF, whose colours are not known. */
  | { kind: 'unknown'; index: number; box: Box };

const IDENTITY: Matrix = [1, 0, 0, 1, 0, 0];

/** `m` applied first, then `n`. */
export function compose(m: Matrix, n: Matrix): Matrix {
  const [a, b, c, d, e, f] = m;
  const [p, q, r, s, t, u] = n;
  return [
    a * p + b * r,
    a * q + b * s,
    c * p + d * r,
    c * q + d * s,
    e * p + f * r + t,
    e * q + f * s + u,
  ];
}

export function apply([a, b, c, d, e, f]: Matrix, x: number, y: number): [number, number] {
  return [a * x + c * y + e, b * x + d * y + f];
}

export function invert([a, b, c, d, e, f]: Matrix): Matrix {
  const det = a * d - b * c;
  if (det === 0) return [0, 0, 0, 0, 0, 0];
  return [d / det, -b / det, -c / det, a / det, (c * f - d * e) / det, (b * e - a * f) / det];
}

/** How much a transform scales lengths, on average over directions. */
export const scaleOf = ([a, b, c, d]: Matrix) => Math.sqrt(Math.abs(a * d - b * c));

export const emptyBox = (): Box => ({ x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity });

export function grow(box: Box, x: number, y: number): void {
  box.x0 = Math.min(box.x0, x);
  box.y0 = Math.min(box.y0, y);
  box.x1 = Math.max(box.x1, x);
  box.y1 = Math.max(box.y1, y);
}

export const isEmpty = (box: Box) => !(box.x1 > box.x0 && box.y1 > box.y0);

export function intersect(a: Box, b: Box | undefined): Box {
  if (!b) return a;
  return {
    x0: Math.max(a.x0, b.x0),
    y0: Math.max(a.y0, b.y0),
    x1: Math.min(a.x1, b.x1),
    y1: Math.min(a.y1, b.y1),
  };
}

export const unite = (a: Box, b: Box): Box => ({
  x0: Math.min(a.x0, b.x0),
  y0: Math.min(a.y0, b.y0),
  x1: Math.max(a.x1, b.x1),
  y1: Math.max(a.y1, b.y1),
});

export const toRect = ({ x0, y0, x1, y1 }: Box): Rect => ({
  x: x0,
  y: y0,
  width: x1 - x0,
  height: y1 - y0,
});

/** The corners of a box in one space, bounded in another. */
export function mapBox(m: Matrix, { x0, y0, x1, y1 }: Box): Box {
  const out = emptyBox();
  for (const [x, y] of [
    [x0, y0],
    [x1, y0],
    [x0, y1],
    [x1, y1],
  ] as const) {
    const [px, py] = apply(m, x, y);
    grow(out, px, py);
  }
  return out;
}

/** The points of a path with its curves cut into lines, one polygon per subpath. */
function polygons(segments: readonly PathSegment[]): [number, number][][] {
  const found: [number, number][][] = [];
  let current: [number, number][] = [];
  let [x, y] = [0, 0];
  for (const segment of segments) {
    if (segment[0] === 'M') {
      if (current.length > 0) found.push(current);
      [x, y] = [segment[1], segment[2]];
      current = [[x, y]];
    } else if (segment[0] === 'L') {
      [x, y] = [segment[1], segment[2]];
      current.push([x, y]);
    } else if (segment[0] === 'C') {
      const [, ax, ay, bx, by, ex, ey] = segment;
      for (let i = 1; i <= 8; i++) {
        const t = i / 8;
        const u = 1 - t;
        current.push([
          u * u * u * x + 3 * u * u * t * ax + 3 * u * t * t * bx + t * t * t * ex,
          u * u * u * y + 3 * u * u * t * ay + 3 * u * t * t * by + t * t * t * ey,
        ]);
      }
      [x, y] = [ex, ey];
    } else if (current.length > 0) {
      found.push(current);
      const [start] = current;
      current = start ? [[start[0], start[1]]] : [];
      if (start) [x, y] = start;
    }
  }
  if (current.length > 0) found.push(current);
  return found;
}

export function pathBox(segments: readonly PathSegment[]): Box {
  const box = emptyBox();
  for (const segment of segments) {
    for (let i = 1; i + 1 < segment.length; i += 2) {
      grow(box, segment[i] as number, segment[i + 1] as number);
    }
  }
  return box;
}

/** Whether a point is inside a filled path. */
export function inside({ segments, rule }: PathData, px: number, py: number): boolean {
  let winding = 0;
  let crossings = 0;
  for (const polygon of polygons(segments)) {
    for (let i = 0; i < polygon.length; i++) {
      const [ax, ay] = polygon[i] as [number, number];
      const [bx, by] = polygon[(i + 1) % polygon.length] as [number, number];
      if (ay <= py ? by > py : by <= py) {
        const x = ax + ((py - ay) / (by - ay)) * (bx - ax);
        if (x > px) {
          crossings++;
          winding += by > ay ? 1 : -1;
        }
      }
    }
  }
  return rule === 'evenodd' ? crossings % 2 === 1 : winding !== 0;
}

/** The colour a paint has at a point of its own space. */
export function samplePaint(paint: Paint, x: number, y: number): Rgba {
  if (paint.kind === 'solid') return [...toRgb(paint.color), paint.opacity ?? 1];
  let t: number;
  if (paint.kind === 'linear') {
    const [dx, dy] = [paint.to.x - paint.from.x, paint.to.y - paint.from.y];
    const length = dx * dx + dy * dy;
    t = length === 0 ? 0 : ((x - paint.from.x) * dx + (y - paint.from.y) * dy) / length;
  } else {
    t = paint.radius === 0 ? 1 : Math.hypot(x - paint.center.x, y - paint.center.y) / paint.radius;
  }
  t = Math.min(1, Math.max(0, t));
  const stops = paint.stops;
  const first = stops[0];
  if (!first) return [0, 0, 0, 0];
  let before = first;
  for (const stop of stops) {
    if (stop.at > t) {
      const span = stop.at - before.at;
      const k = span <= 0 ? 1 : (t - before.at) / span;
      const [a, b] = [toRgb(before.color), toRgb(stop.color)];
      const [oa, ob] = [before.opacity ?? 1, stop.opacity ?? 1];
      return [
        a[0] + (b[0] - a[0]) * k,
        a[1] + (b[1] - a[1]) * k,
        a[2] + (b[2] - a[2]) * k,
        oa + (ob - oa) * k,
      ];
    }
    before = stop;
  }
  return [...toRgb(before.color), before.opacity ?? 1];
}

export interface Scene {
  /** The state each command was drawn in, by its index. */
  states: State[];
  layers: Layer[];
}

/** Walks a display list, keeping what each command was drawn under. */
export function sceneOf(list: DisplayList): Scene {
  const states: State[] = [];
  const layers: Layer[] = [];
  let state: State = { ctm: IDENTITY, opacity: 1 };
  const saved: State[] = [];
  const page: Box = { x0: 0, y0: 0, x1: list.pageSize.width, y1: list.pageSize.height };
  const placed = (box: Box) => {
    const shown = intersect(intersect(box, state.clip), page);
    return isEmpty(shown) ? undefined : shown;
  };
  list.commands.forEach((command: DisplayCommand, index) => {
    states.push(state);
    switch (command.op) {
      case 'save':
        saved.push(state);
        break;
      case 'restore':
        state = saved.pop() ?? state;
        break;
      case 'transform':
        state = { ...state, ctm: compose(command.m, state.ctm) };
        break;
      case 'opacity':
        state = { ...state, opacity: command.value };
        break;
      case 'clip': {
        const box = mapBox(state.ctm, pathBox(command.path.segments));
        state = { ...state, clip: intersect(box, state.clip) };
        break;
      }
      case 'path': {
        if (!command.fill) break;
        const box = placed(mapBox(state.ctm, pathBox(command.path.segments)));
        if (!box) break;
        layers.push({
          kind: 'fill',
          index,
          box,
          inverse: invert(state.ctm),
          path: command.path,
          paint: command.fill,
          opacity: state.opacity,
        });
        break;
      }
      case 'image': {
        const { x, y, width, height } = command;
        const box = placed(mapBox(state.ctm, { x0: x, y0: y, x1: x + width, y1: y + height }));
        if (!box) break;
        layers.push({
          kind: 'image',
          index,
          box,
          inverse: invert(state.ctm),
          assetId: command.assetId,
          rect: { x, y, width, height },
          opacity: state.opacity,
        });
        break;
      }
      case 'pdfPage': {
        const { x, y, width, height } = command;
        const box = placed(mapBox(state.ctm, { x0: x, y0: y, x1: x + width, y1: y + height }));
        if (box) layers.push({ kind: 'unknown', index, box });
        break;
      }
      default:
        break;
    }
  });
  return { states, layers };
}

const within = (box: Box, x: number, y: number) =>
  x >= box.x0 && x <= box.x1 && y >= box.y0 && y <= box.y1;

/** The average colour of a picture's pixels around a point, `radius` pixels each way. */
function samplePixels({ width, height, data }: Pixels, u: number, v: number, radius: number): Rgba {
  const cx = Math.min(width - 1, Math.max(0, Math.floor(u * width)));
  const cy = Math.min(height - 1, Math.max(0, Math.floor(v * height)));
  const sum = [0, 0, 0, 0];
  let count = 0;
  for (let py = Math.max(0, cy - radius); py <= Math.min(height - 1, cy + radius); py++) {
    for (let px = Math.max(0, cx - radius); px <= Math.min(width - 1, cx + radius); px++) {
      const at = (py * width + px) * 4;
      for (let k = 0; k < 4; k++) sum[k] = (sum[k] as number) + (data[at + k] as number) / 255;
      count++;
    }
  }
  const [r, g, b, a] = sum.map((value) => value / Math.max(count, 1)) as Rgba;
  return [r, g, b, a];
}

/**
 * The colour behind a point on the page, under the command at `index`: what was painted there before it,
 * over a white page. Undefined where that is not known, such as a picture with no pixels given.
 */
export function backgroundAt(
  scene: Scene,
  index: number,
  x: number,
  y: number,
  pixels: PixelSource | undefined,
  /** Points around the point to average a picture over. */
  reach: number,
): Rgb | undefined {
  const above: Rgba[] = [];
  let base: Rgb = [1, 1, 1];
  for (let i = scene.layers.length - 1; i >= 0; i--) {
    const layer = scene.layers[i] as Layer;
    if (layer.index >= index || !within(layer.box, x, y)) continue;
    if (layer.kind === 'unknown') return undefined;
    const [lx, ly] = apply(layer.inverse, x, y);
    let colour: Rgba;
    if (layer.kind === 'fill') {
      if (!inside(layer.path, lx, ly)) continue;
      colour = samplePaint(layer.paint, lx, ly);
    } else {
      const found = pixels?.(layer.assetId);
      if (!found) return undefined;
      const { rect } = layer;
      const u = (lx - rect.x) / rect.width;
      const v = (ly - rect.y) / rect.height;
      const radius = Math.max(0, Math.round((reach / rect.width) * found.width));
      colour = samplePixels(found, u, v, Math.min(radius, 8));
    }
    colour = [colour[0], colour[1], colour[2], colour[3] * layer.opacity];
    if (colour[3] >= 0.999) {
      base = [colour[0], colour[1], colour[2]];
      break;
    }
    if (colour[3] > 0) above.push(colour);
  }
  for (let i = above.length - 1; i >= 0; i--) base = over(above[i] as Rgba, base);
  return base;
}

export const over = ([r, g, b, a]: Rgba, [br, bg, bb]: Rgb): Rgb => [
  r * a + br * (1 - a),
  g * a + bg * (1 - a),
  b * a + bb * (1 - a),
];
