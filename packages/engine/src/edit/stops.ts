// Where a caret can stand on a line, from the glyphs the text engine placed (rich-text-editor spec, section 6).
import type { LineBox } from '../contracts/layout';

/** A stretch of one grapheme cluster of text on a line: its offsets in the box's text and its x range. */
export interface Slice {
  /** UTF-16 offsets in the box's text, `from` before `to`; equal for text that stands for no character. */
  from: number;
  to: number;
  /** Left and right edges, from the left of the box. */
  left: number;
  right: number;
  direction: 'ltr' | 'rtl';
}

/** A place a caret can stand: an offset in the box's text at an x. */
export interface Stop {
  offset: number;
  x: number;
  direction: 'ltr' | 'rtl';
}

const segmenter = new Intl.Segmenter(undefined, { granularity: 'grapheme' });

/** Where each grapheme cluster begins in `text`, and then where it ends. */
function graphemeEdges(text: string): number[] {
  // Nearly every cluster is one character, and starting the segmenter for each is slow.
  if (text.length === 1) return [0, 1];
  const edges: number[] = [];
  for (const { index } of segmenter.segment(text)) edges.push(index);
  edges.push(text.length);
  return edges;
}

/**
 * The text of a line as slices of one grapheme cluster each, left to right as drawn. A cluster that
 * several characters were shaped into (a ligature) is divided evenly between its graphemes, so that a caret
 * can stand between them. A line with no `map` has none.
 */
export function lineSlices(line: LineBox): Slice[] {
  const { map } = line;
  if (!map) return [];
  const slices: Slice[] = [];
  for (const [r, run] of line.runs.entries()) {
    const base = map.runs[r] as number;
    // A hyphen added at the end of a line is no character of the text.
    if (base < 0 || run.glyphs.length === 0) continue;
    const rtl = run.direction === 'rtl';
    const runEnd = map.ends[r] as number;

    // Glyphs sharing a cluster, in the order drawn, each with the x it starts at.
    const groups: { cluster: number; left: number }[] = [];
    for (let g = 0; g < run.glyphs.length; g++) {
      const cluster = run.clusters[g] as number;
      const last = groups.at(-1);
      if (last && last.cluster === cluster) last.left = Math.min(last.left, run.x[g] as number);
      else groups.push({ cluster, left: run.x[g] as number });
    }
    // The text of a cluster runs to the next larger offset, or the end of the run's text.
    const offsets = [...new Set(groups.map((group) => group.cluster))].sort((a, b) => a - b);
    const textEnd = (cluster: number) => offsets[offsets.indexOf(cluster) + 1] ?? run.text.length;

    for (const [g, group] of groups.entries()) {
      const left = group.left;
      const right = groups[g + 1]?.left ?? runEnd;
      const from = group.cluster;
      const to = textEnd(from);
      const edges = graphemeEdges(run.text.slice(from, to));
      const count = Math.max(1, edges.length - 1);
      const width = right - left;
      for (let k = 0; k < count; k++) {
        // Within a cluster that reads right to left, the first grapheme is the rightmost.
        const slot = rtl ? count - 1 - k : k;
        slices.push({
          from: map.origin[base + from + (edges[k] ?? 0)] as number,
          to: map.origin[base + from + (edges[k + 1] ?? to - from)] as number,
          left: left + (width * slot) / count,
          right: left + (width * (slot + 1)) / count,
          direction: rtl ? 'rtl' : 'ltr',
        });
      }
    }
  }
  return slices.sort((a, b) => a.left - b.left || a.right - b.right);
}

/**
 * Every place a caret can stand on the line, left to right. An offset where the text changes direction
 * has two, one at each side, so that the caret can be drawn where the writer means it.
 */
export function lineStops(line: LineBox): Stop[] {
  const stops: Stop[] = [];
  const add = (offset: number, x: number, direction: 'ltr' | 'rtl') => {
    const same = stops.find((stop) => stop.offset === offset && Math.abs(stop.x - x) < 1e-3);
    if (!same) stops.push({ offset, x, direction });
  };
  for (const slice of lineSlices(line)) {
    // The start of a cluster is at its left in left-to-right text, and at its right otherwise.
    const rtl = slice.direction === 'rtl';
    add(slice.from, rtl ? slice.right : slice.left, slice.direction);
    add(slice.to, rtl ? slice.left : slice.right, slice.direction);
  }
  return stops.sort((a, b) => a.x - b.x || a.offset - b.offset);
}
