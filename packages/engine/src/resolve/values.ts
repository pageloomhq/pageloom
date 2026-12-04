// Reads what fields and blocks show: the data, and the template's computed values over it
// (adr/0037).
import {
  createCalculations,
  Decimal,
  ExpressionError,
  type JsonValue,
  type Value,
} from '@pageloom/core';
import type { ValueReader } from '../contracts/plugin';
import { RenderError, renderError } from '../render/error';
import { readPath, textOf } from './data';
import { formatValue } from './format-value';

export function createValues(
  computed: Readonly<Record<string, string>> | undefined,
  data: JsonValue,
): ValueReader {
  const calculations = createCalculations(computed, data);

  /** Expression errors as render errors, which say where they happened. */
  const guarded = <T>(path: string, task: () => T): T => {
    try {
      return task();
    } catch (error) {
      if (!(error instanceof ExpressionError)) throw error;
      const stage = error.code.startsWith('data.') ? 'data' : 'expressions';
      const at = error.path ?? path;
      throw new RenderError([{ code: error.code, message: error.message, path: at, stage }]);
    }
  };

  /** The value at a path, and whether a computed name starts it. */
  const find = (path: string): { value: Value; computed: boolean } => {
    const [name = '', ...rest] = path.split('.');
    let value = calculations.scope.computed?.(name);
    if (value === undefined) {
      return { value: readPath(data, path) as Value, computed: false };
    }
    if (rest.length > 0) {
      if (value instanceof Decimal) throw renderError('data.required', path);
      value = readPath({ [name]: value as JsonValue }, path) as Value;
    }
    return { value, computed: true };
  };

  return {
    text(path, format) {
      return guarded(path, () => {
        const found = find(path);
        let { value } = found;
        if (format !== undefined) {
          if (typeof value === 'number') value = Decimal.fromNumber(value);
          return formatValue(value, format, path);
        }
        // Computed numbers are exact; the data's own are written as they always were.
        if (value instanceof Decimal) return value.toString();
        if (found.computed && typeof value === 'number') {
          return Decimal.fromNumber(value).toString();
        }
        return textOf(value as JsonValue, path);
      });
    },
    list(path) {
      return guarded(path, () => {
        const { value } = find(path);
        if (!Array.isArray(value)) throw renderError('data.type', path);
        return value;
      });
    },
  };
}
