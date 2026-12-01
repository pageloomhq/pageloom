// Wraps a paragraph at spaces and measures it. Unicode line breaking is item 1.2. Each line is
// ordered for direction on its own, not as part of the whole paragraph.
import type { Direction } from './bidi';
import { itemize } from './itemize';
import { shapeLine } from './line';
import type { LoadedFont } from './shape';

export interface ParagraphStyle {
  /** Fallback chain, most preferred first. */
  fonts: readonly LoadedFont[];
  size: number;
  direction?: Direction;
  lang?: string;
}

export interface Paragraph {
  /** Width of the longest word. */
  minWidth: number;
  /** Width of the text on one line. */
  maxWidth: number;
  /**
   * The height of each line at this width, and its baseline from its top: from the first font and
   * those the lines are set in, so that they are even and other text has no part in them.
   */
  metrics(width: number): { lineHeight: number; baseline: number };
  /** The lines at this width. A word wider than it stands alone on a line. */
  lines(width: number): readonly string[];
}

// Widths cross into Taffy as 32-bit floats, which may come back slightly smaller.
const TOLERANCE = 0.01;
// Sixty-fourths of a point are exact as 32-bit floats.
const roundUp = (width: number) => Math.ceil(width * 64) / 64;

/** Runs of spaces count as one space, and spaces at either end are dropped. */
export function createParagraph(
  text: string,
  { fonts, size, direction = 'ltr', lang }: ParagraphStyle,
): Paragraph {
  const words = text.split(' ').filter(Boolean);
  const options = { fonts, size, direction, x: 0, y: 0, ...(lang !== undefined && { lang }) };
  const measure = (line: string) => shapeLine(line, options).width;
  const cache = new Map<number, string[]>();
  function lines(width: number): string[] {
    let result = cache.get(width);
    if (result) return result;
    result = [];
    let line = '';
    for (const word of words) {
      const longer = line ? `${line} ${word}` : word;
      if (line && measure(longer) > width + TOLERANCE) {
        result.push(line);
        line = word;
      } else {
        line = longer;
      }
    }
    if (line) result.push(line);
    cache.set(width, result);
    return result;
  }

  const heights = new Map<number, { lineHeight: number; baseline: number }>();
  function metrics(width: number) {
    let result = heights.get(width);
    if (result) return result;
    const runs = lines(width).flatMap((line) => itemize(line, fonts, direction));
    const set = new Set(runs.map((run) => run.fontId));
    const measured = fonts.filter((font, i) => i === 0 || set.has(font.id));
    const scaled = (value: 'ascender' | 'descender') =>
      Math.max(0, ...measured.map((font) => (font[value] * size) / font.unitsPerEm));
    const baseline = scaled('ascender');
    result = { lineHeight: baseline + scaled('descender'), baseline };
    heights.set(width, result);
    return result;
  }

  return {
    minWidth: roundUp(Math.max(0, ...words.map(measure))),
    maxWidth: roundUp(measure(words.join(' '))),
    metrics,
    lines,
  };
}
