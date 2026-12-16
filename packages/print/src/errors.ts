// The error `print` throws, with the stable codes of the spec (docs/specs/print-package.md, section 15).

export type PrintErrorCode =
  | 'print.invalid_options'
  | 'print.cancelled'
  | 'html.too_large'
  | 'html.parse_error'
  | 'resource.font_missing'
  | 'resource.image_missing'
  | 'resource.image_unsupported'
  | 'math.parse_error'
  | 'template.missing_value'
  | 'render.page_limit'
  | 'render.timeout'
  | 'output.pdfa_violation'
  | 'output.signature_failed';

export class PrintError extends Error {
  constructor(
    readonly code: PrintErrorCode,
    message: string,
    /** Where in the options, such as `page.margins.top`. */
    readonly path?: string,
  ) {
    super(path === undefined ? message : `${path}: ${message}`);
    this.name = 'PrintError';
  }
}

/** A problem that does not stop printing. */
export interface PrintWarning {
  code: string;
  message: string;
  selector?: string;
}
