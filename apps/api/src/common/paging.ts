// Cursor paging for list routes that keep answering a plain array (existing clients see
// the same shape). The next page's cursor travels in the `X-Next-Cursor` header; none means the end.
import { BadRequestException, t } from 'temenos';

/** Answered on a list route when there is more. */
export const NEXT_CURSOR = 'x-next-cursor';

/** `limit` (1-200, default 200) and the `cursor` a previous page's X-Next-Cursor gave. */
export const PageQuery = {
  limit: t.Optional(t.Numeric({ minimum: 1, maximum: 200 })),
  cursor: t.Optional(t.String({ maxLength: 200 })),
};

export const DEFAULT_LIMIT = 200;

/** An opaque cursor from the sort key of the last row shown. */
export function encodeCursor(parts: readonly string[]): string {
  return Buffer.from(JSON.stringify(parts)).toString('base64url');
}

/** The parts of a cursor (null: the first page); 400 CURSOR_INVALID when it is not one of ours. */
export function decodeCursor(cursor: string | undefined, length: number): string[] | null {
  if (!cursor) return null;
  let parts: unknown;
  try {
    parts = JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8'));
  } catch {
    parts = null;
  }
  if (
    Array.isArray(parts) &&
    parts.length === length &&
    parts.every((p) => typeof p === 'string' && p.length <= 100)
  ) {
    return parts as string[];
  }
  throw badCursor();
}

/** 400 CURSOR_INVALID. */
export function badCursor(): BadRequestException {
  return new BadRequestException('The cursor is not one this list gave.', {
    code: 'CURSOR_INVALID',
  });
}
