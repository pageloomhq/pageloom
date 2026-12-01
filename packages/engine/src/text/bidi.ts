// The Unicode bidirectional algorithm (UAX #9) for one line that is a whole paragraph.
import bidiFactory from 'bidi-js';

export type Direction = 'ltr' | 'rtl';

const bidi = bidiFactory();

// A character of each class that a single UTF-16 unit holds.
const STAND_INS: Partial<Record<string, string>> = {
  L: 'a',
  R: '\u05d0',
  AL: '\u0627',
  AN: '\u0660',
  EN: '0',
  ES: '+',
  ET: '$',
  CS: ',',
  NSM: '\u0300',
  BN: '\u00ad',
  ON: '!',
};

/**
 * bidi-js 1.1.0 treats right-to-left characters above U+FFFF as left to right. Each character
 * there is replaced by two of its class, which keeps all offsets.
 */
function withoutPairs(text: string): string {
  return text.replace(/[\u{10000}-\u{10ffff}]/gu, (char) => {
    const standIn = STAND_INS[bidi.getBidiCharTypeName(char)];
    return standIn === undefined ? char : standIn + standIn;
  });
}

// What rule L1 moves to the paragraph's level at the end of a line: spaces, isolates, and the
// invisible characters the algorithm ignores.
const TRAILING = new Set([
  'WS',
  'BN',
  'FSI',
  'LRI',
  'RLI',
  'PDI',
  'LRE',
  'RLE',
  'LRO',
  'RLO',
  'PDF',
]);

/** Where the characters that rule L1 resets at the end of a line start. */
export function trailingStart(text: string, from: number, to: number): number {
  let start = to;
  while (start > from) {
    // A character above U+FFFF takes two units, which are never parted.
    const pair = start - 1 > from && (text.codePointAt(start - 2) as number) > 0xffff;
    const at = start - (pair ? 2 : 1);
    if (!TRAILING.has(bidi.getBidiCharTypeName(text.slice(at, start)))) break;
    start = at;
  }
  return start;
}

/** One embedding level per UTF-16 unit. Odd levels read right to left. */
export function embeddingLevels(text: string, direction: Direction): Uint8Array {
  // Includes rule L1: spaces at the end of the line take the paragraph's level.
  return bidi.getEmbeddingLevels(withoutPairs(text), direction).levels;
}

const ISOLATES = new Set(['LRI', 'RLI', 'FSI']);

/**
 * The direction of the first letter, skipping isolated text (rules P2 and P3). Left to right if
 * there is none.
 */
export function firstStrong(text: string): Direction {
  let isolated = 0;
  for (const char of text) {
    const type = bidi.getBidiCharTypeName(char);
    if (ISOLATES.has(type)) isolated++;
    else if (type === 'PDI') isolated = Math.max(0, isolated - 1);
    else if (isolated === 0) {
      if (type === 'L') return 'ltr';
      if (type === 'R' || type === 'AL') return 'rtl';
    }
  }
  return 'ltr';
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
