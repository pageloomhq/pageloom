// Code point tables for the three scripts of the 0.7 spike. Item 1.2 replaces them with full
// Unicode data. Tables, not Intl or RegExp classes, so every runtime gives the same answer.

export type Script = 'Latn' | 'Deva' | 'Arab';

type Range = readonly [from: number, to: number];

const SCRIPTS: readonly (readonly [Script, readonly Range[]])[] = [
  [
    'Latn',
    [
      [0x41, 0x5a],
      [0x61, 0x7a],
      [0xc0, 0xd6],
      [0xd8, 0xf6],
      [0xf8, 0x24f],
      [0x1e00, 0x1eff],
    ],
  ],
  // The dandas (U+0964, U+0965) are shared between Indic scripts.
  [
    'Deva',
    [
      [0x900, 0x963],
      [0x966, 0x97f],
      [0xa8e0, 0xa8ff],
    ],
  ],
  // The Arabic comma, semicolon, question mark and tatweel are shared with other scripts.
  [
    'Arab',
    [
      [0x600, 0x60b],
      [0x60d, 0x61a],
      [0x61c, 0x61e],
      [0x620, 0x63f],
      [0x641, 0x6ff],
      [0x750, 0x77f],
      [0x8a0, 0x8ff],
      [0xfb50, 0xfdff],
      [0xfe70, 0xfefc],
    ],
  ],
];

// Characters that belong to the one before them: combining marks, joiners, variation selectors.
const ATTACHED: readonly Range[] = [
  [0x300, 0x36f],
  [0x610, 0x61a],
  [0x64b, 0x65f],
  [0x670, 0x670],
  [0x6d6, 0x6dc],
  [0x6df, 0x6e4],
  [0x6e7, 0x6e8],
  [0x6ea, 0x6ed],
  [0x8d3, 0x8e1],
  [0x8e3, 0x903],
  [0x93a, 0x93c],
  [0x93e, 0x94f],
  [0x951, 0x957],
  [0x962, 0x963],
  [0x200c, 0x200d],
  [0x20d0, 0x20ff],
  [0xa8e0, 0xa8f1],
  [0xfe00, 0xfe0f],
];

// Default ignorable characters: HarfBuzz hides them, so no font needs a glyph for them. The Hangul
// fillers are left out because fonts draw them.
const IGNORABLE: readonly Range[] = [
  [0xad, 0xad],
  [0x34f, 0x34f],
  [0x61c, 0x61c],
  [0x17b4, 0x17b5],
  [0x180b, 0x180f],
  [0x200b, 0x200f],
  [0x202a, 0x202e],
  [0x2060, 0x206f],
  [0xfe00, 0xfe0f],
  [0xfeff, 0xfeff],
  [0xfff0, 0xfff8],
  [0x1bca0, 0x1bca3],
  [0x1d173, 0x1d17a],
  [0xe0000, 0xe0fff],
];

const within = (ranges: readonly Range[], code: number) =>
  ranges.some(([from, to]) => code >= from && code <= to);

/** Undefined for characters shared between scripts, such as spaces, digits and punctuation. */
export function scriptOf(code: number): Script | undefined {
  return SCRIPTS.find(([, ranges]) => within(ranges, code))?.[0];
}

export const isAttached = (code: number): boolean => within(ATTACHED, code);

export const isIgnorable = (code: number): boolean => within(IGNORABLE, code);
