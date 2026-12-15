// @pageloom/print: HTML to PDF (docs/specs/print-package.md). PR.1: options, defaults, lengths and errors.
export { PrintError, type PrintErrorCode, type PrintWarning } from './errors';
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
