// A section's page setup in points. Item 2.1 adds the remaining sizes and options.
import type { Box, PdfPageRef, Section } from '@pageloom/core';
import type { Size } from '@pageloom/display-list';
import { renderError } from '../render/error';

const SIZES: Partial<Record<string, Size>> = {
  A3: { width: 841.89, height: 1190.55 },
  A4: { width: 595.28, height: 841.89 },
  A5: { width: 419.53, height: 595.28 },
  Letter: { width: 612, height: 792 },
  Legal: { width: 612, height: 1008 },
};

/** Half an inch from the page's edge, if the template names no distance. */
const DISTANCE = 36;

export interface PageGeometry {
  size: Size;
  margins: Box;
  headerDistance: number;
  footerDistance: number;
  /** A page of an uploaded PDF under the content (adr/0054). */
  background?: { pdf: PdfPageRef; perPage: 'all' | 'first' | 'rest' };
}

export function pageGeometry({ page }: Section, path: string): PageGeometry {
  for (const key of [
    'continuous',
    'firstPageMargins',
    'mirrored',
    'gutter',
    'bleed',
    'cropMarks',
  ] as const) {
    if (page[key]) throw renderError('render.unsupported', `${path}.page.${key}`);
  }
  const found = typeof page.size === 'string' ? SIZES[page.size] : page.size;
  if (!found) throw renderError('render.unsupported', `${path}.page.size`);
  const landscape = page.orientation === 'landscape';
  const size = {
    width: landscape ? found.height : found.width,
    height: landscape ? found.width : found.height,
  };
  const { margins, headerDistance = DISTANCE, footerDistance = DISTANCE } = page;
  if (
    !(size.width - margins.left - margins.right > 0) ||
    !(size.height - margins.top - margins.bottom > 0)
  ) {
    throw renderError('render.unsupported', `${path}.page.margins`, 'They leave no room.');
  }
  const { background } = page;
  if (!background) return { size, margins, headerDistance, footerDistance };
  // Only a PDF page is drawn so far.
  for (const key of ['color', 'image'] as const) {
    if (background[key]) throw renderError('render.unsupported', `${path}.page.background.${key}`);
  }
  if (!background.pdf) {
    throw renderError('render.unsupported', `${path}.page.background`, 'It names no PDF.');
  }
  const perPage = background.perPage ?? 'all';
  return {
    size,
    margins,
    headerDistance,
    footerDistance,
    background: { pdf: background.pdf, perPage },
  };
}
