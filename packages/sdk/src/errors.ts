/** One problem with a field of the request, as the API lists them. */
export interface FieldProblem {
  path: string;
  message: string;
  [key: string]: unknown;
}

/**
 * An answer other than 2xx. `code` is stable (such as `DATA_INVALID` or `CREDITS_EXHAUSTED`);
 * messages may change. Quote `requestId` when you contact support.
 */
export class PageloomError extends Error {
  override readonly name = 'PageloomError';
  readonly status: number;
  readonly code: string;
  readonly requestId: string | null;
  /** Every validation problem, when the request itself was refused. */
  readonly fields: FieldProblem[];
  /** More about the error, such as `errors` for `DATA_INVALID`. */
  readonly details: Record<string, unknown>;
  /** The whole error body. */
  readonly body: unknown;

  constructor(status: number, body: unknown, requestId: string | null) {
    const b = (body && typeof body === 'object' ? body : {}) as Record<string, unknown>;
    super(typeof b.message === 'string' ? b.message : `HTTP ${status}`);
    this.status = status;
    this.code = typeof b.code === 'string' ? b.code : `HTTP_${status}`;
    this.requestId = typeof b.requestId === 'string' ? b.requestId : requestId;
    this.fields = Array.isArray(b.fields) ? (b.fields as FieldProblem[]) : [];
    this.details =
      b.details && typeof b.details === 'object' ? (b.details as Record<string, unknown>) : {};
    this.body = body;
  }
}

/** The request never got an answer: network failure or timeout, after the retries. */
export class PageloomConnectionError extends Error {
  override readonly name = 'PageloomConnectionError';
  override readonly cause: unknown;
  constructor(message: string, cause: unknown) {
    super(message);
    this.cause = cause;
  }
}
