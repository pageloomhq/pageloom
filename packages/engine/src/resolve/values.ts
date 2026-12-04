// Reads what fields and blocks show: the data, and the template's computed values over it
// (adr/0037).
import {
  createCalculations,
  Decimal,
  ExpressionError,
  type Format,
  type JsonValue,
  parseExpression,
  type Value,
} from '@pageloom/core';
import type { ValueReader } from '../contracts/plugin';
import { RenderError, renderError } from '../render/error';
import { readPath, textOf } from './data';
import { type Formatting, formatValue } from './format-value';

/** The work all the expressions and joined lists of a document may take (adr/0035). */
export const DOCUMENT_STEPS = 5_000_000;

/** What the engine itself asks of the values, besides what plugins do. */
export interface Values extends ValueReader {
  /** Whether a condition holds. Nothing does not. */
  condition(source: string, path: string): boolean;
}

export function createValues(
  computed: Readonly<Record<string, string>> | undefined,
  data: JsonValue,
): Values {
  const calculations = createCalculations(computed, data, { steps: DOCUMENT_STEPS });
  const formatting: Formatting = {
    formatters: new Map(),
    spend(steps) {
      calculations.budget.steps -= steps;
      if (calculations.budget.steps < 0) {
        throw new ExpressionError('expr.limit', 'It takes too much work.');
      }
    },
  };
  // The data does not change, and blocks ask again for what they have shown: each answer is kept.
  const shown = new Map<string, string>();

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

  const read = (path: string, format: Format | undefined): string =>
    guarded(path, () => {
      const found = find(path);
      let { value } = found;
      if (format !== undefined) {
        if (typeof value === 'number') value = Decimal.fromNumber(value);
        return formatValue(value, format, path, formatting);
      }
      // Computed numbers are exact; the data's own are written as they always were.
      if (value instanceof Decimal) return value.toString();
      if (found.computed && typeof value === 'number') return Decimal.fromNumber(value).toString();
      return textOf(value as JsonValue, path);
    });

  return {
    text(path, format) {
      if (format === undefined) return read(path, format);
      const key = JSON.stringify([path, format]);
      let text = shown.get(key);
      if (text === undefined) {
        text = read(path, format);
        shown.set(key, text);
      }
      return text;
    },
    condition(source, path) {
      return guarded(path, () => {
        const found = calculations.evaluate(parseExpression(source));
        if (typeof found === 'boolean') return found;
        if (found === null) return false;
        throw new ExpressionError('expr.type', 'A condition is true or false.');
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
