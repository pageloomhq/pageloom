// Reads values from the data by dotted path. Expressions and formats arrive with item 1.4.
import type { JsonValue } from '@pageloom/core';
import { renderError } from '../render/error';

/** Only the data's own properties are read, never what objects inherit. */
export function readPath(data: JsonValue, path: string): JsonValue {
  let value = data;
  for (const key of path.split('.')) {
    const found =
      typeof value === 'object' && value !== null && Object.hasOwn(value, key)
        ? (value as Record<string, JsonValue>)[key]
        : undefined;
    // An array has own properties besides its items, such as `length`.
    if (found === undefined || (Array.isArray(value) && !/^(0|[1-9]\d*)$/.test(key))) {
      throw renderError('data.required', path);
    }
    value = found;
  }
  return value;
}

/** A value as text. Null is empty; objects and lists have no text. */
export function textOf(value: JsonValue, path: string): string {
  if (value === null) return '';
  if (typeof value === 'object') throw renderError('data.type', path);
  return String(value);
}
