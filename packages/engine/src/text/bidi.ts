// The Unicode bidirectional algorithm (UAX #9) for one line that is a whole paragraph.
import bidiFactory from 'bidi-js';

export type Direction = 'ltr' | 'rtl';

const bidi = bidiFactory();

/** One embedding level per UTF-16 unit. Odd levels read right to left. */
export function embeddingLevels(text: string, direction: Direction): Uint8Array {
  const { levels } = bidi.getEmbeddingLevels(text, direction);
  // Rule L1: spaces at the end of the line take the paragraph's level.
  const base = direction === 'rtl' ? 1 : 0;
  for (let i = text.length - 1; i >= 0 && text[i] === ' '; i--) levels[i] = base;
  return levels;
}

/** Rule L2: runs in logical order, returned from left to right. */
export function visualOrder<T extends { level: number }>(runs: readonly T[]): T[] {
  const order = [...runs];
  const highest = Math.max(0, ...order.map((run) => run.level));
  for (let level = highest; level > 0; level--) {
    let start = 0;
    while (start < order.length) {
      let end = start;
      while (end < order.length && (order[end]?.level ?? 0) >= level) end++;
      if (end > start) order.splice(start, end - start, ...order.slice(start, end).reverse());
      start = end + 1;
    }
  }
  return order;
}
