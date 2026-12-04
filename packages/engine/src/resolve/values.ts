// Reads what fields and blocks show: the data, and the template's computed values over it
// (adr/0037).
import {
  createCalculations,
  Decimal,
  type Expression,
  ExpressionError,
  evaluate,
  type Format,
  type JsonValue,
  parseExpression,
  type Scope,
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
  /** The data read here: the document's, or an item's. */
  data: JsonValue;
  /** Whether a condition holds. Nothing does not. */
  condition(source: string, path: string): boolean;
  /**
   * The items of a list that a repeat shows: those `where` holds for, in the order of `sortBy`.
   * Each has values of its own, which know its place among those shown.
   */
  items(binding: string, rules: { where?: string; sortBy?: string }, path: string): Values[];
}

/** Where an item stands: in its list as sent, for messages, and as its parent's. */
interface Item {
  data: JsonValue;
  parent: Context;
  path: string;
  index: number;
  count: number;
}

interface Context {
  scope: Scope;
  /** Undefined for the document itself. */
  item?: Item;
  root: Context;
}

const POSITIONS = new Set(['$index', '$first', '$last', '$count']);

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

  /** A path from the top of the payload, for messages. */
  const full = ({ item }: Context, path: string) =>
    item && !path.startsWith('$') ? `${item.path}.${path}` : path;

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

  /** Reads the data, naming what is missing from the top of the payload. */
  const read = (context: Context, from: JsonValue, path: string): Value => {
    try {
      return readPath(from, path) as Value;
    } catch (error) {
      const [first] = error instanceof RenderError ? error.errors : [];
      if (!first?.path || !context.item) throw error;
      throw new RenderError([{ ...first, path: full(context, first.path) }]);
    }
  };

  /** The value at a path, and whether a computed name starts it. */
  const find = (context: Context, path: string): { value: Value; computed: boolean } => {
    const [name = '', ...rest] = path.split('.');
    const missing = () => renderError('data.required', full(context, path));
    if (name === '$root' || name === '$parent') {
      const from = name === '$root' ? context.root : context.item?.parent;
      if (!from) throw missing();
      if (rest.length > 0) return find(from, rest.join('.'));
      return { value: from.scope.data as Value, computed: false };
    }
    const { item } = context;
    if (POSITIONS.has(name)) {
      if (!item || rest.length > 0) throw missing();
      const { index, count } = item;
      if (name === '$first') return { value: index === 0, computed: false };
      if (name === '$last') return { value: index === count - 1, computed: false };
      const number = Decimal.of(BigInt(name === '$index' ? index : count));
      return { value: number, computed: false };
    }
    // Computed names are the document's: inside an item a bare name is the item's.
    let value = context.scope.computed?.(name);
    if (value === undefined) {
      return { value: read(context, context.scope.data, path), computed: false };
    }
    if (rest.length > 0) {
      if (value instanceof Decimal) throw missing();
      value = read(context, { [name]: value as JsonValue }, path);
    }
    return { value, computed: true };
  };

  const reader = (context: Context): Values => {
    // The data does not change, and blocks ask again for what they have shown.
    const shown = new Map<string, string>();

    const textAt = (path: string, format: Format | undefined): string =>
      guarded(path, () => {
        const found = find(context, path);
        let { value } = found;
        if (format !== undefined) {
          if (typeof value === 'number') value = Decimal.fromNumber(value);
          return formatValue(value, format, full(context, path), formatting);
        }
        // Computed numbers are exact; the data's own are written as they always were.
        if (value instanceof Decimal) return value.toString();
        if (found.computed && typeof value === 'number') {
          return Decimal.fromNumber(value).toString();
        }
        return textOf(value as JsonValue, full(context, path));
      });

    const list = (path: string): readonly JsonValue[] =>
      guarded(path, () => {
        const { value } = find(context, path);
        if (!Array.isArray(value)) throw renderError('data.type', full(context, path));
        return value;
      });

    const run = (expression: Expression, scope: Scope) =>
      evaluate(expression, scope, calculations.budget);

    const holds = (expression: Expression, scope: Scope): boolean => {
      const found = run(expression, scope);
      if (typeof found === 'boolean') return found;
      if (found === null) return false;
      throw new ExpressionError('expr.type', 'A condition is true or false.');
    };

    /** What `sortBy` gives for an item: a number, text, or nothing. */
    const keyOf = (expression: Expression, scope: Scope): Decimal | string | null => {
      const found = run(expression, scope);
      if (found === null || typeof found === 'string' || found instanceof Decimal) return found;
      throw new ExpressionError('expr.type', 'Items are sorted by numbers or by text.');
    };

    /** Rising order, with nothing last. Items of one key keep their order. */
    const rising = (a: Decimal | string | null, b: Decimal | string | null): number => {
      if (a === null || b === null) return a === b ? 0 : a === null ? 1 : -1;
      if (a instanceof Decimal && b instanceof Decimal) return a.compare(b);
      if (typeof a === 'string' && typeof b === 'string') {
        // Reading long text is work, as in expressions.
        formatting.spend(Math.floor(Math.min(a.length, b.length) / 100));
        return a < b ? -1 : a > b ? 1 : 0;
      }
      throw new ExpressionError('expr.type', 'Items are sorted by numbers or by text, not both.');
    };

    const child = (item: Item): Context => {
      const { data: own, index, count, path } = item;
      const scope: Scope = { data: own, parent: context.scope, item: { index, count }, path };
      return { scope, item, root: context.root };
    };

    return {
      data: context.scope.data,
      text(path, format) {
        if (format === undefined) return textAt(path, format);
        const key = JSON.stringify([path, format]);
        let text = shown.get(key);
        if (text === undefined) {
          text = textAt(path, format);
          shown.set(key, text);
        }
        return text;
      },
      list,
      condition(source, path) {
        return guarded(path, () => holds(parseExpression(source), context.scope));
      },
      items(binding, { where, sortBy }, path) {
        const found = list(binding);
        return guarded(path, () => {
          // Each item is work, even for a repeat that asks nothing of it.
          formatting.spend(found.length);
          const condition = where === undefined ? undefined : parseExpression(where);
          const order = sortBy === undefined ? undefined : parseExpression(sortBy);
          const sent = full(context, binding);
          const at = (data: JsonValue, original: number, index: number, count: number) =>
            child({ data, parent: context, path: `${sent}[${original}]`, index, count });
          let kept = found.map((data, original) => ({ data, original }));
          if (condition) {
            kept = kept.filter(({ data, original }) =>
              holds(condition, at(data, original, original, found.length).scope),
            );
          }
          if (order) {
            kept = kept
              .map((entry, index) => {
                const { scope } = at(entry.data, entry.original, index, kept.length);
                return { ...entry, key: keyOf(order, scope) };
              })
              .sort((a, b) => rising(a.key, b.key));
          }
          return kept.map(({ data, original }, index) =>
            reader(at(data, original, index, kept.length)),
          );
        });
      },
    };
  };

  const root = { scope: calculations.scope } as Context;
  root.root = root;
  return reader(root);
}
