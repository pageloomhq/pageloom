// What is set again on every page is bounded for the whole document: a few items over many pages
// would otherwise make more than memory holds (adr/0044).
import type { LayoutBox } from '../contracts/layout';
import { renderError } from './error';

export const MOST_REPEATED = { glyphs: 5_000_000, boxes: 500_000 };

const DETAIL = 'Headers, footers, underlays and overlays repeat too much over the pages.';

/** Counts the boxes of headers, footers, underlays and overlays as each page gets them. */
export function createRepeatBudget(most = MOST_REPEATED): (box: LayoutBox) => void {
  let glyphs = 0;
  let boxes = 0;
  const count = (box: LayoutBox) => {
    // A line costs as much as a box, also one with no glyphs.
    boxes += 1 + (box.lines?.length ?? 0);
    for (const line of box.lines ?? []) {
      for (const run of line.runs) glyphs += run.glyphs.length;
      // A picture costs as a glyph does: it is a command on every page.
      glyphs += line.images?.length ?? 0;
    }
    if (boxes > most.boxes) throw renderError('render.block_limit', box.source.blockId, DETAIL);
    if (glyphs > most.glyphs) throw renderError('render.text_limit', box.source.blockId, DETAIL);
    for (const child of box.children) count(child);
  };
  return count;
}
