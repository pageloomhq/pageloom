// What a document was rendered with that is not what it asked for. Item 1.13 adds the rest of the
// render report.
import { ERROR_CODES, type ErrorCode, type PageloomError } from '@pageloom/core';

export interface Warnings {
  add(code: ErrorCode, path: string, detail: string): void;
  /** Each warning once, in an order that does not depend on how they arose. */
  list(): PageloomError[];
}

export function createWarnings(): Warnings {
  const found = new Map<string, PageloomError>();
  return {
    add(code, path, detail) {
      const message = `${ERROR_CODES[code]} ${detail}`;
      found.set(JSON.stringify([code, path, message]), {
        code,
        message,
        path,
        stage: 'resources',
      });
    },
    list: () => [...found].sort(([a], [b]) => (a < b ? -1 : 1)).map(([, warning]) => warning),
  };
}
