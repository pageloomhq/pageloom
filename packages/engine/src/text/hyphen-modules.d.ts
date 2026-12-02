// `hyphen` has no types. Only what hyphenate.ts uses is declared.
declare module 'hyphen' {
  export default function createHyphenator(
    patterns: readonly unknown[],
    options?: { html?: boolean; minWordLength?: number; hyphenChar?: string },
  ): (text: string) => string;
}
declare module 'hyphen/patterns/*' {
  /** The levels, the pattern tree and, in some sets, a table of exceptions that is written to. */
  const patterns: readonly [unknown, unknown, object?];
  export default patterns;
}
