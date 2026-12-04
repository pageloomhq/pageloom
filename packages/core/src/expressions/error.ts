import { ERROR_CODES, type ErrorCode } from '../errors/catalog';

/** Why an expression cannot be read or worked out. Messages never repeat values from the data. */
export class ExpressionError extends Error {
  override name = 'ExpressionError';

  constructor(
    readonly code: ErrorCode,
    readonly detail?: string,
    /** The name or dotted path that was looked for. */
    readonly path?: string,
  ) {
    super(detail ? `${ERROR_CODES[code]} ${detail}` : ERROR_CODES[code]);
  }
}
