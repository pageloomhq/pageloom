import { PdfError } from '../error';

export type PdfParseCode =
  | 'pdf.not_pdf'
  | 'pdf.damaged'
  | 'pdf.encrypted'
  | 'pdf.unsupported'
  | 'pdf.limit'
  | 'pdf.no_page';

/** A file the parser refuses. It is the only error the parser throws on bad input. */
export class PdfParseError extends PdfError {
  override name = 'PdfParseError';
  constructor(
    readonly code: PdfParseCode,
    message: string,
    options?: { cause?: unknown },
  ) {
    super(message, options);
  }
}

export const damaged = (message: string): PdfParseError =>
  new PdfParseError('pdf.damaged', message);

/**
 * Runs parser code so that only a `PdfParseError` leaves it. Anything else is a bug in the parser, kept as
 * the `cause` of a `pdf.damaged` error, so that a fuzz test can tell the two apart.
 */
export function guard<T>(run: () => T): T {
  try {
    return run();
  } catch (error) {
    if (error instanceof PdfParseError) throw error;
    throw new PdfParseError('pdf.damaged', 'the file could not be read', { cause: error });
  }
}
