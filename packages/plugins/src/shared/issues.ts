import { ERROR_CODES, type ErrorCode } from '@pageloom/core';
import type { ValidationIssue } from '@pageloom/engine';

export function issue(code: ErrorCode, path: string, detail?: string): ValidationIssue {
  const message = detail ? `${ERROR_CODES[code]} ${detail}` : ERROR_CODES[code];
  const stage = code.startsWith('data.') ? 'data' : 'render';
  return { code, message, path, stage, severity: 'error' };
}

// `false`, an empty list and an empty object ask for nothing, so they may be spelled out.
const asks = (value: unknown) =>
  value !== undefined &&
  value !== false &&
  !(typeof value === 'object' && value !== null && Object.keys(value).length === 0);

/** An issue for each property that asks for something not rendered yet. */
export const unsupported = (value: object, keys: readonly string[], path: string) =>
  keys
    .filter((key) => asks((value as Record<string, unknown>)[key]))
    .map((key) => issue('render.unsupported', `${path}.${key}`));
