// A section's page setup in points. Item 2.1 adds the remaining options.
import type { Box, PdfPageRef, Section } from '@pageloom/core';
import { MAX_BLEED, type PrintMarks, type Size } from '@pageloom/display-list';
import { renderError } from '../render/error';

const MM = 72 / 25.4;
const IN = 72;
const pt = (width: number, height: number, unit: number): Size => ({
  width: Math.round(width * unit * 100) / 100,
  height: Math.round(height * unit * 100) / 100,
});

// Portrait sizes, from the standards' millimetres (ISO 216, ISO 269, JIS P 0138) and inches.
const A = [
  [841, 1189],
  [594, 841],
  [420, 594],
  [297, 420],
  [210, 297],
  [148, 210],
  [105, 148],
  [74, 105],
  [52, 74],
  [37, 52],
  [26, 37],
] as const;
const B = [
  [1000, 1414],
  [707, 1000],
  [500, 707],
  [353, 500],
  [250, 353],
  [176, 250],
  [125, 176],
  [88, 125],
  [62, 88],
  [44, 62],
  [31, 44],
] as const;

const SIZES: Partial<Record<string, Size>> = {
  ...Object.fromEntries(A.map(([w, h], n) => [`A${n}`, pt(w, h, MM)])),
  ...Object.fromEntries(B.map(([w, h], n) => [`B${n}`, pt(w, h, MM)])),
  C4: pt(229, 324, MM),
  C5: pt(162, 229, MM),
  C6: pt(114, 162, MM),
  DL: pt(110, 220, MM),
  Letter: pt(8.5, 11, IN),
  Legal: pt(8.5, 14, IN),
  // A ledger is a tabloid turned on its side: ask for `landscape` to get it.
  Tabloid: pt(11, 17, IN),
  Ledger: pt(11, 17, IN),
  Executive: pt(7.25, 10.5, IN),
  Statement: pt(5.5, 8.5, IN),
  'JIS-B4': pt(257, 364, MM),
  'JIS-B5': pt(182, 257, MM),
  // Rolls: as long as the content, up to what a PDF can hold (continuous pages).
  Receipt58: { width: Math.round(58 * MM * 100) / 100, height: 14400 },
  Receipt80: { width: Math.round(80 * MM * 100) / 100, height: 14400 },
};

/** The portrait size of a named page, in points. */
export const presetSize = (preset: string): Size | undefined => SIZES[preset];

/** The largest side a PDF reader accepts (PDF 1.7, Annex C). */
const MAX_SIDE = 14400;

/** Half an inch from the page's edge, if the template names no distance. */
const DISTANCE = 36;

export interface PageGeometry {
  size: Size;
  margins: Box;
  /** For the first page of the section, whole. */
  firstPageMargins?: Box;
  mirrored: boolean;
  /** One page as long as its content, up to `size.height`, and then another (a roll). */
  continuous: boolean;
  headerDistance: number;
  footerDistance: number;
  /** Bleed and crop marks, printed outside the page (adr/0129). */
  print?: PrintMarks;
  /** A page of an uploaded PDF under the content (adr/0054). */
  background?: { pdf: PdfPageRef; perPage: 'all' | 'first' | 'rest' };
}

export function pageGeometry({ page }: Section, path: string): PageGeometry {
  const bleed = page.bleed ?? 0;
  if (!(bleed >= 0 && bleed <= MAX_BLEED)) {
    throw renderError('render.unsupported', `${path}.page.bleed`, 'Bleed may be 72 pt at most.');
  }
  const print: PrintMarks | undefined =
    bleed > 0 || page.cropMarks ? { bleed, marks: page.cropMarks ? 'crop' : 'none' } : undefined;
  const found = typeof page.size === 'string' ? SIZES[page.size] : page.size;
  if (!found) throw renderError('render.unsupported', `${path}.page.size`);
  const continuous = page.continuous === true || /^Receipt/.test(String(page.size));
  if (continuous && page.orientation === 'landscape') {
    throw renderError(
      'render.unsupported',
      `${path}.page.orientation`,
      'A roll has no orientation.',
    );
  }
  // The dialog's smaller limits (51 mm sides, 25 mm of content) are the editor's to enforce.
  if (Math.max(found.width, found.height) > MAX_SIDE) {
    throw renderError(
      'render.unsupported',
      `${path}.page.size`,
      'A side may be 14,400 pt at most.',
    );
  }
  const landscape = page.orientation === 'landscape';
  const size = continuous
    ? { width: found.width, height: MAX_SIDE }
    : {
        width: landscape ? found.height : found.width,
        height: landscape ? found.width : found.height,
      };
  const { headerDistance = DISTANCE, footerDistance = DISTANCE, mirrored = false, gutter } = page;
  // The gutter is part of the margin on its edge, and mirrored pages then swap the sides.
  const withGutter = (box: Box): Box =>
    gutter ? { ...box, [gutter.edge]: box[gutter.edge] + gutter.size } : box;
  const margins = withGutter(page.margins);
  const firstPageMargins = page.firstPageMargins
    ? withGutter({ ...page.margins, ...page.firstPageMargins })
    : undefined;
  for (const [name, found] of [
    ['margins', margins],
    ['firstPageMargins', firstPageMargins],
  ] as const) {
    if (!found) continue;
    if (
      !(size.width - found.left - found.right > 0) ||
      !(size.height - found.top - found.bottom > 0)
    ) {
      throw renderError('render.unsupported', `${path}.page.${name}`, 'They leave no room.');
    }
  }
  // A section is laid out at one width, so the first page may move its content but not narrow it.
  if (
    firstPageMargins &&
    Math.abs(firstPageMargins.left + firstPageMargins.right - margins.left - margins.right) > 0.001
  ) {
    throw renderError(
      'render.unsupported',
      `${path}.page.firstPageMargins`,
      'Its left and right must add up to the same as the margins, so that every page is as wide.',
    );
  }
  const base = {
    size,
    margins,
    ...(firstPageMargins && { firstPageMargins }),
    mirrored,
    continuous,
    headerDistance,
    footerDistance,
    ...(print && { print }),
  };
  if (print && continuous) {
    throw renderError('render.unsupported', `${path}.page.bleed`, 'A roll has no bleed or marks.');
  }
  const { background } = page;
  if (!background) return base;
  // Only a PDF page is drawn so far.
  for (const key of ['color', 'image'] as const) {
    if (background[key]) throw renderError('render.unsupported', `${path}.page.background.${key}`);
  }
  if (!background.pdf) {
    throw renderError('render.unsupported', `${path}.page.background`, 'It names no PDF.');
  }
  const perPage = background.perPage ?? 'all';
  return { ...base, background: { pdf: background.pdf, perPage } };
}
