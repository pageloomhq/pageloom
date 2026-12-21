// Underline and strike: strokes under or through text, placed by its style's own font (adr/0030).
// Underlines are broken around ink afterwards, once all the glyphs of a line are placed.
import type { Paint } from '@pageloom/display-list';
import type { LeaderLine } from '../contracts/layout';
import type { LoadedFont } from './shape';

export interface Decorated {
  underline?: boolean;
  strike?: boolean;
  highlight?: Paint;
  /** No glyph is drawn: a black bar stands in its place (adr/0216). */
  redacted?: boolean;
}

export interface Strokes {
  underlines: LeaderLine[];
  strikes: LeaderLine[];
  highlights: LeaderLine[];
}

// Positions closer than this are one: sums of advances carry rounding errors.
const SAME = 1e-3;

/**
 * Adds a stroke, or lengthens the last one where it continues that. Pieces come from left to right,
 * so no earlier stroke can be continued.
 */
function add(strokes: LeaderLine[], next: LeaderLine): void {
  const last = strokes.at(-1);
  const continues =
    last &&
    Math.abs(last.x + last.length - next.x) < SAME &&
    Math.abs(last.y - next.y) < SAME &&
    Math.abs(last.stroke.width - next.stroke.width) < SAME &&
    JSON.stringify(last.stroke.paint) === JSON.stringify(next.stroke.paint);
  if (continues) last.length = next.x + next.length - last.x;
  else strokes.push(next);
}

/** Where a piece of text is: `y` is the line's baseline, from which the text may be raised. */
export interface Piece {
  x: number;
  y: number;
  width: number;
  size: number;
  rise: number;
  /** The size of the text around it, which `size` is smaller than where it is raised or lowered. */
  base: number;
  color: Paint;
}

/**
 * Adds the strokes for a piece of text. `font` is the first of the text's style, so that fallback
 * fonts do not move the strokes within a phrase. An underline stays where that of the text around
 * it is; a strike goes through the text where it is.
 */
export function decorate(
  { underlines, strikes, highlights }: Strokes,
  { underline, strike, highlight }: Decorated,
  font: LoadedFont,
  { x, y, width, size, rise, base, color }: Piece,
): void {
  if (highlight && width > 0) {
    // From the ascent to the descent of the text where it is, raised or lowered with it.
    const scale = size / font.unitsPerEm;
    const top = y - rise - font.ascender * scale;
    const height = (font.ascender + font.descender) * scale;
    add(highlights, {
      x,
      y: top + height / 2,
      length: width,
      stroke: { paint: highlight, width: height },
    });
  }
  const wanted = [
    [underlines, underline && font.underline, y, base],
    [strikes, strike && font.strikeout, y - rise, size],
  ] as const;
  for (const [strokes, line, baseline, em] of wanted) {
    if (!line || width <= 0) continue;
    const scale = em / font.unitsPerEm;
    const thickness = line.thickness * scale;
    // The font gives the top of the stroke, upwards from the baseline.
    const middle = baseline - line.top * scale + thickness / 2;
    add(strokes, { x, y: middle, length: width, stroke: { paint: color, width: thickness } });
  }
}
