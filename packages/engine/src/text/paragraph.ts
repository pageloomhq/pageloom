// Wraps a paragraph at spaces and measures it. Unicode line breaking is item 1.2. Each line is
// ordered for direction on its own, not as part of the whole paragraph.
import type { Direction } from './bidi';
import { shapeLine } from './line';
import type { LoadedFont } from './shape';

export interface ParagraphStyle {
  /** Fallback chain, most preferred first. */
  fonts: readonly LoadedFont[];
  size: number;
  direction?: Direction;
}

export interface Paragraph {
  /** Width of the longest word. */
  minWidth: number;
  /** Width of the text on one line. */
  maxWidth: number;
  lineHeight: number;
  /** From the top of a line to its baseline. */
  baseline: number;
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
  { fonts, size, direction = 'ltr' }: ParagraphStyle,
): Paragraph {
  const words = text.split(' ').filter(Boolean);
  const measure = (line: string) => shapeLine(line, { fonts, size, direction, x: 0, y: 0 }).width;
  // One line height for the whole chain, so it does not change with the scripts on a line.
  const scaled = (value: 'ascender' | 'descender') =>
    Math.max(0, ...fonts.map((font) => (font[value] * size) / font.unitsPerEm));
  const baseline = scaled('ascender');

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

  return {
    minWidth: roundUp(Math.max(0, ...words.map(measure))),
    maxWidth: roundUp(measure(words.join(' '))),
    lineHeight: baseline + scaled('descender'),
    baseline,
    lines,
  };
}
