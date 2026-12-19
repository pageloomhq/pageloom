// Caret positions in a laid-out line (docs/specs/rich-text-editor.md, section 6), from the glyph clusters
// and the line's map to the block's text. Right-to-left runs are placed by their cluster edges; visual
// caret movement across direction changes is milestone E5.
import type { LineBox } from '@pageloom/engine';

type Line = Pick<LineBox, 'runs' | 'map' | 'start' | 'end'>;

/** Caret x for each offset of a line, from the glyphs' clusters; offsets inside a cluster share it out. */
export function caretStops(line: Line): number[] {
  const count = line.end - line.start;
  const xs: number[] = new Array(count + 1).fill(Number.NaN);
  const map = line.map;
  if (map) {
    line.runs.forEach((run, i) => {
      const base = map.runs[i] ?? -1;
      if (base < 0) return;
      const rtl = run.direction === 'rtl';
      for (let g = 0; g < run.glyphs.length; g += 1) {
        const at = (map.origin[base + (run.clusters[g] ?? 0)] ?? 0) - line.start;
        if (at >= 0 && at <= count && Number.isNaN(xs[at] as number)) {
          // Right to left, a cluster starts at its right edge: the next glyph's start, or the run's end.
          xs[at] = rtl ? (g === 0 ? (map.ends[i] ?? 0) : (run.x[g - 1] ?? 0)) : (run.x[g] ?? 0);
        }
      }
      const endAt = (map.origin[base + run.text.length] ?? line.end) - line.start;
      const endX = rtl ? (run.x[run.glyphs.length - 1] ?? 0) : (map.ends[i] ?? 0);
      if (endAt >= 0 && endAt <= count && Number.isNaN(xs[endAt] as number)) xs[endAt] = endX;
    });
  }
  // Fill the gaps: inside a ligature, between the known edges; before the first, at the line's start.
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
  return xs;
}
