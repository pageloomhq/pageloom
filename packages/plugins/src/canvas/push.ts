// How far items that ask to be pushed move down for what grows above them (adr/0044).
import type { Frame } from '@pageloom/core';

// Frames are rounded to 0.01 pt, so touching boxes count as above and below.
const SLACK = 0.01;

export interface Placed {
  frame: Frame;
  pushDown?: boolean;
  /** How much taller than its frame the item's content is. */
  growth: number;
}

/**
 * The shift of each item. One with `pushDown` moves by the most that any item above it, whose
 * frame ends at or above its top, has grown and been pushed. Others stay.
 */
export function pushes(items: readonly Placed[]): number[] {
  const shift = items.map(() => 0);
  // Each item is settled before any it stands above: those that end higher come first.
  const order = items.map((_, i) => i);
  const top = (i: number) => (items[i] as Placed).frame.y;
  const end = (i: number) => top(i) + (items[i] as Placed).frame.h;
  order.sort((a, b) => top(a) - top(b) || end(a) - end(b) || a - b);
  for (const [at, i] of order.entries()) {
    if (!(items[i] as Placed).pushDown) continue;
    let most = 0;
    for (const j of order.slice(0, at)) {
      if (end(j) <= top(i) + SLACK) {
        most = Math.max(most, (shift[j] as number) + (items[j] as Placed).growth);
      }
    }
    shift[i] = most;
  }
  return shift;
}
