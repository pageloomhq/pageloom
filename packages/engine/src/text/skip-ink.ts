// Breaks underlines where glyphs cross them, so that descenders and the dots below letters stay
// clear (adr/0030). The gaps follow the outlines, not the boxes around the glyphs.
import type { GlyphRun } from '@pageloom/display-list';
import type { LeaderLine } from '../contracts/layout';
import type { LoadedFont } from './shape';

type Point = [x: number, y: number];
type Interval = [from: number, to: number];

// Straight pieces a curve is cut into: far finer than the room left beside the ink.
const STEPS = 8;

const outlines = new WeakMap<LoadedFont, Map<number, Point[][]>>();

/** The contours of a glyph as closed polygons, in font units with y upwards. */
function contoursOf(font: LoadedFont, glyph: number): Point[][] {
  let known = outlines.get(font);
  if (!known) {
    known = new Map();
    outlines.set(font, known);
  }
  let found = known.get(glyph);
  if (found) return found;
  found = [];
  let contour: Point[] = [];
  for (const { type, values } of font.font.glyphToJson(glyph)) {
    if (type === 'Z') continue;
    if (type === 'M') {
      contour = [];
      found.push(contour);
    }
    const from = contour.at(-1);
    const points: Point[] = [];
    for (let i = 0; i < values.length; i += 2) {
      points.push([values[i] as number, values[i + 1] as number]);
    }
    if (!from || points.length === 1) {
      contour.push(...points);
      continue;
    }
    // A curve: the point it ends at, after one or two control points.
    for (let step = 1; step <= STEPS; step++) {
      // De Casteljau: the points between neighbours, until one is left.
      let left = [from, ...points];
      const t = step / STEPS;
      while (left.length > 1) {
        left = left.slice(1).map(([x, y], i): Point => {
          const [x0, y0] = left[i] as Point;
          return [x0 + (x - x0) * t, y0 + (y - y0) * t];
        });
      }
      contour.push(left[0] as Point);
    }
  }
  known.set(glyph, found);
  return found;
}

/** From where to where a contour has ink between the heights `low` and `high`. */
function within(contour: readonly Point[], low: number, high: number): Interval | undefined {
  let from = Number.POSITIVE_INFINITY;
  let to = Number.NEGATIVE_INFINITY;
  for (const [i, [x1, y1]] of contour.entries()) {
    const [x0, y0] = contour.at(i - 1) as Point;
    if (Math.max(y0, y1) <= low || Math.min(y0, y1) >= high) continue;
    // The shares of the edge that are between the two heights.
    const at = (y: number) => (y1 === y0 ? 0 : (y - y0) / (y1 - y0));
    const ends = y1 === y0 ? [0, 1] : [at(low), at(high)];
    for (const end of ends) {
      const x = x0 + (x1 - x0) * Math.min(1, Math.max(0, end));
      from = Math.min(from, x);
      to = Math.max(to, x);
    }
  }
  return from <= to ? [from, to] : undefined;
}

/** Where the glyphs of the runs have ink in the band a stroke covers, from left to right. */
function crossings(
  { y, stroke }: LeaderLine,
  runs: readonly GlyphRun[],
  fonts: ReadonlyMap<string, LoadedFont>,
): Interval[] {
  const found: Interval[] = [];
  for (const run of runs) {
    const font = fonts.get(run.fontId) as LoadedFont;
    const scale = run.size / font.unitsPerEm;
    for (const [i, glyph] of run.glyphs.entries()) {
      const baseline = run.y[i] as number;
      const low = (baseline - y - stroke.width / 2) / scale;
      const high = (baseline - y + stroke.width / 2) / scale;
      const box = font.font.glyphExtents(glyph);
      // The height of a box is negative: it reaches down from its top.
      if (!box || box.yBearing <= low || box.yBearing + box.height >= high) continue;
      for (const contour of contoursOf(font, glyph)) {
        const ink = within(contour, low, high);
        const x = run.x[i] as number;
        if (ink) found.push([x + ink[0] * scale, x + ink[1] * scale]);
      }
    }
  }
  return found.sort(([a], [b]) => a - b);
}

/**
 * The strokes with room left on both sides of any ink that crosses them, as wide as the stroke is
 * thick. Pieces shorter than that are left out.
 */
export function skipInk(
  strokes: readonly LeaderLine[],
  runs: readonly GlyphRun[],
  fonts: ReadonlyMap<string, LoadedFont>,
): LeaderLine[] {
  return strokes.flatMap((line) => {
    const room = line.stroke.width;
    const end = line.x + line.length;
    const pieces: LeaderLine[] = [];
    let from = line.x;
    const keep = (to: number) => {
      if (to - from >= room) pieces.push({ ...line, x: from, length: to - from });
    };
    for (const [left, right] of crossings(line, runs, fonts)) {
      if (right + room <= from || left - room >= end) continue;
      keep(Math.min(left - room, end));
      from = Math.max(from, right + room);
    }
    keep(end);
    return pieces;
  });
}
