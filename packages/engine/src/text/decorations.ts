// Underline and strike: strokes under or through text, placed by its style's own font (adr/0030).
// Underlines are broken around ink afterwards, once all the glyphs of a line are placed.
import type { Paint } from '@pageloom/display-list';
import type { LeaderLine } from '../contracts/layout';
import type { LoadedFont } from './shape';

export interface Decorated {
  underline?: boolean;
  strike?: boolean;
}

export interface Strokes {
  underlines: LeaderLine[];
  strikes: LeaderLine[];
}

// Positions closer than this are one: sums of advances carry rounding errors.
const SAME = 1e-3;

/** Adds a stroke, lengthening an earlier one that it continues. */
function add(strokes: LeaderLine[], next: LeaderLine): void {
  const paint = JSON.stringify(next.stroke.paint);
  const before = strokes.find(
    ({ x, y, length, stroke }) =>
      Math.abs(x + length - next.x) < SAME &&
      Math.abs(y - next.y) < SAME &&
      Math.abs(stroke.width - next.stroke.width) < SAME &&
      JSON.stringify(stroke.paint) === paint,
  );
  if (before) before.length = next.x + next.length - before.x;
  else strokes.push(next);
}

/**
 * Adds the strokes for a piece of text from `x`, `width` wide, on the baseline `y`. `font` is the
 * first of the text's style, so that fallback fonts do not move the strokes within a phrase.
 */
export function decorate(
  { underlines, strikes }: Strokes,
  { underline, strike }: Decorated,
  font: LoadedFont,
  { x, y, width, size, color }: Record<'x' | 'y' | 'width' | 'size', number> & { color: Paint },
): void {
  const scale = size / font.unitsPerEm;
  const wanted = [
    [underlines, underline && font.underline],
    [strikes, strike && font.strikeout],
  ] as const;
  for (const [strokes, line] of wanted) {
    if (!line || width <= 0) continue;
    const thickness = line.thickness * scale;
    // The font gives the top of the stroke, upwards from the baseline.
    const middle = y - line.top * scale + thickness / 2;
    add(strokes, { x, y: middle, length: width, stroke: { paint: color, width: thickness } });
  }
}
