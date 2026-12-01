// One unbroken line: itemize, shape, and place the runs in visual order.
import type { PdfGlyph } from '@pageloom/pdf';
import { type Direction, visualOrder } from './bidi';
import { TextError } from './error';
import { itemize } from './itemize';
import { type LoadedFont, shapeRun } from './shape';

export interface LineOptions {
  /** Fallback chain, most preferred first. */
  fonts: readonly LoadedFont[];
  size: number;
  /** Left end of the line on its baseline, from the top-left of the page. */
  x: number;
  y: number;
  /** Paragraph direction. */
  direction?: Direction;
}

export interface LineRun {
  fontId: string;
  glyphs: PdfGlyph[];
}

export interface Line {
  /** From left to right. */
  runs: LineRun[];
  width: number;
}

export function shapeLine(text: string, { fonts, size, x, y, direction }: LineOptions): Line {
  if (new Set(fonts.map((font) => font.id)).size !== fonts.length) {
    throw new TextError('two fonts have the same ID');
  }
  let pen = x;
  const runs = visualOrder(itemize(text, fonts, direction)).map((run) => {
    const font = fonts.find((candidate) => candidate.id === run.fontId);
    if (!font) throw new TextError(`unknown font: ${run.fontId}`);
    const { glyphs, width } = shapeRun(text, run, font, { size, x: pen, y });
    pen += width;
    return { fontId: font.id, glyphs };
  });
  return { runs, width: pen - x };
}
