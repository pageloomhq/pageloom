// Puppeteer's and Playwright's `page.pdf()` options as print options (spec, section 14; adr/0109), so a
// call can move over with its header and footer templates unchanged.
import { PAGE_PRESETS, type PagePreset } from '@pageloom/core';
import type { PrintWarning } from '../errors';
import type { HeaderFooter, Length, PrintOptions } from '../options';

/** The `page.pdf()` options this reads; others are reported and left out. */
export interface PuppeteerPdfOptions {
  format?: string;
  width?: string | number;
  height?: string | number;
  margin?: {
    top?: string | number;
    right?: string | number;
    bottom?: string | number;
    left?: string | number;
  };
  landscape?: boolean;
  displayHeaderFooter?: boolean;
  headerTemplate?: string;
  footerTemplate?: string;
  printBackground?: boolean;
  pageRanges?: string;
  scale?: number;
  preferCSSPageSize?: boolean;
  outline?: boolean;
  tagged?: boolean;
  [other: string]: unknown;
}

/** Puppeteer's own header and footer when `displayHeaderFooter` is on without templates. */
const DEFAULT_HEADER =
  '<div style="font-size: 8pt; display: flex; width: 100%"><span class="date"></span><span style="flex: 1; text-align: center" class="title"></span></div>';
const DEFAULT_FOOTER =
  '<div style="font-size: 8pt; display: flex; width: 100%"><span style="flex: 1" class="url"></span><span><span class="pageNumber"></span>/<span class="totalPages"></span></span></div>';

const KNOWN = new Set([
  'format',
  'width',
  'height',
  'margin',
  'landscape',
  'displayHeaderFooter',
  'headerTemplate',
  'footerTemplate',
  'printBackground',
  'pageRanges',
  'scale',
  'preferCSSPageSize',
  'outline',
  'tagged',
]);
/** Options about the browser or the file, which mean nothing here. */
const IGNORED = new Set(['path', 'timeout', 'omitBackground', 'waitForFonts']);

/** A Puppeteer length: a number is CSS pixels; text keeps its unit. */
const lengthOf = (value: string | number): Length =>
  typeof value === 'number' ? `${value}px` : (value.trim() as Length);

/**
 * Print options for the same document as `page.pdf(given)`. Margins default to none and headers and
 * footers are off unless asked, as in Puppeteer; what cannot be matched is in `warnings`.
 */
export function fromPuppeteerOptions(given: PuppeteerPdfOptions): {
  options: Omit<PrintOptions, 'html'>;
  warnings: PrintWarning[];
} {
  const warnings: PrintWarning[] = [];
  const warn = (message: string) => warnings.push({ code: 'print.not_supported', message });
  const page: NonNullable<PrintOptions['page']> = {};
  const css = given.preferCSSPageSize === true;

  if (!css) {
    if (given.format !== undefined) {
      const wanted = String(given.format).toLowerCase();
      const preset = PAGE_PRESETS.find((name) => name.toLowerCase() === wanted);
      if (preset) page.size = preset as PagePreset;
      else warn(`format ${String(given.format)} is not a known size; A4 is used.`);
    } else if (given.width !== undefined || given.height !== undefined) {
      page.size = {
        width: lengthOf(given.width ?? '8.5in'),
        height: lengthOf(given.height ?? '11in'),
      };
    } else {
      // Puppeteer's default paper.
      page.size = 'Letter';
    }
    const margin = given.margin ?? {};
    page.margins = {
      top: lengthOf(margin.top ?? 0),
      right: lengthOf(margin.right ?? 0),
      bottom: lengthOf(margin.bottom ?? 0),
      left: lengthOf(margin.left ?? 0),
    };
  }
  if (given.landscape) page.orientation = 'landscape';

  const options: Omit<PrintOptions, 'html'> = { page };
  if (given.displayHeaderFooter) {
    const part = (template: string | undefined, fallback: string): HeaderFooter | null =>
      template === undefined
        ? { html: fallback }
        : template.trim() === ''
          ? null
          : { html: template };
    options.header = part(given.headerTemplate, DEFAULT_HEADER);
    options.footer = part(given.footerTemplate, DEFAULT_FOOTER);
  } else if (given.headerTemplate !== undefined || given.footerTemplate !== undefined) {
    warn(
      'headerTemplate and footerTemplate show only with displayHeaderFooter; they are left out.',
    );
  }
  if (given.printBackground === false) {
    warn('printBackground: false is not supported; backgrounds always print.');
  }
  if (given.pageRanges !== undefined && given.pageRanges !== '') {
    warn('pageRanges is not supported yet; every page prints.');
  }
  if (given.scale !== undefined && given.scale !== 1)
    warn('scale is not supported; the scale is 1.');
  if (given.outline !== undefined) options.bookmarks = given.outline;
  if (given.tagged !== undefined) options.output = { tagged: given.tagged };
  for (const key of Object.keys(given)) {
    if (KNOWN.has(key) || given[key] === undefined) continue;
    warn(
      IGNORED.has(key)
        ? `${key} is about the browser or the file and is left out.`
        : `${key} is not a page.pdf() option this reads; it is left out.`,
    );
  }
  return { options, warnings };
}
