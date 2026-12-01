// The Unicode bidirectional algorithm (UAX #9) for one line that is a whole paragraph.
import bidiFactory from 'bidi-js';
import { TextError } from './error';

export type Direction = 'ltr' | 'rtl';

const bidi = bidiFactory();

const RIGHT_TO_LEFT = new Set(['R', 'AL', 'AN']);

// bidi-js 1.1.0 treats right-to-left characters above U+FFFF as left to right.
function rejectUnsupported(text: string): void {
  for (const char of text) {
    const code = char.codePointAt(0) ?? 0;
    if (code > 0xffff && RIGHT_TO_LEFT.has(bidi.getBidiCharTypeName(char))) {
      const name = `U+${code.toString(16).toUpperCase()}`;
      throw new TextError(`right-to-left character ${name} is not supported yet`);
    }
  }
}

/** One embedding level per UTF-16 unit. Odd levels read right to left. */
export function embeddingLevels(text: string, direction: Direction): Uint8Array {
  rejectUnsupported(text);
  // Includes rule L1: spaces at the end of the line take the paragraph's level.
  return bidi.getEmbeddingLevels(text, direction).levels;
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
