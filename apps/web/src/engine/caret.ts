// Caret positions in a laid-out line (docs/specs/rich-text-editor.md, section 6), from the engine's
// grapheme slices of the line (adr/0155). Offsets are the box's text offsets less the line's start.
import { type LineBox, lineSlices } from '@pageloom/engine';

type Line = Pick<LineBox, 'runs' | 'map' | 'start' | 'end'>;

/** What the editor needs of a line's text: caret x per offset, and for mixed lines more. */
export interface LineGeometry {
  /** For each offset from `start` to `end`, the x of a caret there, at the edge where its character begins. */
  xs: number[];
  /**
   * Only for lines with right-to-left text: each offset's character as [left, right], flattened
   * (`[l0, r0, l1, r1, …]`), so that a selection is drawn as several rectangles.
   */
  spans?: number[];
  /**
   * Only for lines with right-to-left text: offsets with a second caret place where the direction changes
   * (the end of the text before), flattened as `[offset, x, …]`.
   */
  alt?: number[];
}

/**
 * A line's geometry, kept while the engine gives the same line again: with its layout cache the lines a
 * change left alone share their runs and map with the layout before (adr/0058).
 */
export function lineGeometry(line: Line): LineGeometry {
  if (!line.map) return measureLine(line);
  const known = measured.get(line.map);
  if (
    known &&
    known.start === line.start &&
    known.end === line.end &&
    known.runs.length === line.runs.length &&
    known.runs.every((run, i) => run === line.runs[i])
  )
    return known.geometry;
  const geometry = measureLine(line);
  measured.set(line.map, { start: line.start, end: line.end, runs: [...line.runs], geometry });
  return geometry;
}

const measured = new WeakMap<
  NonNullable<Line['map']>,
  { start: number; end: number; runs: Line['runs']; geometry: LineGeometry }
>();

function measureLine(line: Line): LineGeometry {
  const count = line.end - line.start;
  const slices = lineSlices(line as LineBox);
  const xs: number[] = new Array(count + 1).fill(Number.NaN);
  const ends: number[] = new Array(count + 1).fill(Number.NaN);
  const rtl = slices.some((slice) => slice.direction === 'rtl');
  const spans: number[] | null = rtl ? new Array(count * 2).fill(Number.NaN) : null;
  for (const slice of slices) {
    const from = slice.from - line.start;
    const to = slice.to - line.start;
    const right = slice.direction === 'rtl';
    // A character begins at its left edge in left-to-right text and at its right edge otherwise.
    const lead = right ? slice.right : slice.left;
    const trail = right ? slice.left : slice.right;
    if (from >= 0 && from <= count && Number.isNaN(xs[from] as number)) xs[from] = lead;
    if (to >= 0 && to <= count && Number.isNaN(ends[to] as number)) ends[to] = trail;
    if (spans) {
      for (let at = Math.max(0, from); at < Math.min(count, to); at += 1) {
        spans[at * 2] = slice.left;
        spans[at * 2 + 1] = slice.right;
      }
    }
  }
  // An offset no character begins at (the line's end) stands where the text before it ends.
  for (let i = 0; i <= count; i += 1) {
    if (Number.isNaN(xs[i] as number) && !Number.isNaN(ends[i] as number))
      xs[i] = ends[i] as number;
  }
  // Fill the gaps (collapsed spaces, text with no glyph): between known edges, else the nearest.
  let last = -1;
  for (let i = 0; i <= count; i += 1) {
    if (Number.isNaN(xs[i] as number)) continue;
    if (last === -1 && i > 0) for (let k = 0; k < i; k += 1) xs[k] = xs[i] as number;
    else if (last >= 0 && i - last > 1) {
      const from = xs[last] as number;
      const step = ((xs[i] as number) - from) / (i - last);
      for (let k = last + 1; k < i; k += 1) xs[k] = from + step * (k - last);
    }
    last = i;
  }
  if (last === -1) xs.fill(0);
  else for (let k = last + 1; k <= count; k += 1) xs[k] = xs[last] as number;
  if (!spans) return { xs };
  const alt: number[] = [];
  for (let at = 0; at < count; at += 1) {
    if (Number.isNaN(spans[at * 2] as number)) {
      spans[at * 2] = xs[at] as number;
      spans[at * 2 + 1] = xs[at] as number;
    }
  }
  for (let i = 1; i <= count; i += 1) {
    const end = ends[i] as number;
    if (!Number.isNaN(end) && Math.abs(end - (xs[i] as number)) > 0.5) alt.push(i, end);
  }
  return { xs, spans, ...(alt.length > 0 && { alt }) };
}

/**
 * The caret places of a block's last line, with one more for each space the text ends with. The engine
 * leaves those spaces out, but a caret that stays put makes the space bar look broken. Runs of spaces are
 * drawn as one, so they count as one here too. The caret stays between `left` and `right`.
 */
export function afterSpaces(
  xs: readonly number[],
  spaces: number,
  width: number,
  [left, right]: readonly [number, number],
): number[] {
  const at = xs.at(-1) ?? left;
  const rtl = xs.length > 1 && at < (xs.at(-2) as number);
  const x = rtl
    ? Math.max(Math.min(left, at), at - width)
    : Math.min(Math.max(right, at), at + width);
  return [...xs, ...new Array<number>(spaces).fill(x)];
}

/** Caret x for each offset of a line. */
export const caretStops = (line: Line): number[] => lineGeometry(line).xs;
