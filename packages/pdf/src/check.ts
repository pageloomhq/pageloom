// The limits on a page's items. Every backend applies them, so a preview never draws a page that
// cannot be written.
import { PdfError } from './error';
import { formatNumber } from './syntax';

// The page size limit of PDF 1.7.
const MAX_PAGE = 14400;

export function checkPageSize(width: number, height: number): void {
  for (const side of [width, height]) {
    if (!(side > 0 && side <= MAX_PAGE)) throw new PdfError(`invalid page size: ${side}`);
  }
}

export function checkColor(color: readonly number[]): void {
  if (color.length !== 3 || !color.every((c) => c >= 0 && c <= 1)) {
    throw new PdfError('colour components must be from 0 to 1');
  }
}

export function checkFontSize(size: number): void {
  if (!(size > 0)) throw new PdfError(`invalid font size: ${size}`);
  formatNumber(size);
}

export function checkGlyph(fontId: string, id: number, glyphCount: number): void {
  if (!Number.isInteger(id) || id < 0 || id >= glyphCount) {
    throw new PdfError(`font ${fontId} has no glyph ${id}`);
  }
}

/** Positions and lengths must be numbers the file can hold. */
export function checkNumbers(...values: number[]): void {
  for (const value of values) formatNumber(value);
}
