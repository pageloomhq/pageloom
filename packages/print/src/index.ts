// @pageloom/print: HTML to PDF (docs/specs/print-package.md).

export { fromPuppeteerOptions, type PuppeteerPdfOptions } from './compat/puppeteer';
export { fromWkhtmltopdfArgs, type WkhtmltopdfCall } from './compat/wkhtmltopdf';
export { PrintError, type PrintErrorCode, type PrintWarning } from './errors';
export type { FallbackFace, FontFallbacks } from './fallbacks';
export {
  type Box,
  DEFAULTS,
  type FontInput,
  type HeaderFooter,
  type ImageDecoder,
  type Length,
  length,
  type Margins,
  type NumberFormat,
  type Permission,
  type PrintOptions,
  pageRanges,
  type ResolvedHeaderFooter,
  type ResolvedOptions,
  type ResolvedVariant,
  resolveOptions,
  type SignerFn,
  type Variant,
} from './options';
export {
  createPrinter,
  type MergeOptions,
  type MergeResult,
  type Printer,
  type PrinterFont,
  type PrinterSetup,
  type PrintLayout,
  type PrintResult,
  type PrintSink,
  type PrintStream,
  type PrintSummary,
  printTemplate,
} from './printer';
