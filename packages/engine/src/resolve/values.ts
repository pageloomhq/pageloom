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

/** The most items all the repeats of a document may take together. */
export const MOST_ITEMS = 100_000;

/** What the engine itself asks of the values, besides what plugins do. */
export interface Values extends ValueReader {
  /** The data read here: the document's, or an item's. */
  data: JsonValue;
  /** Counts work against the document's budget. */
  work(steps: number, path: string): void;
  /** Counts items against the most a document may have. */
  take(items: number, path: string): void;
  /**
   * The items of a list that a repeat shows: those `where` holds for, in the order of `sortBy`.
   * Each gives values of its own, which know its place among those shown; they are made only when
   * asked for. `count: false` leaves them out of the most a document may have, for a list already
   * counted.
   */
  items(
    binding: string,
    rules: { where?: string; sortBy?: string },
    path: string,
    count?: boolean,
  ): (() => Values)[];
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

  /**
   * The context a path starts in, after its `$root` and `$parent` segments, and the segments left.
   * One pass, however many there are.
   */
  const locate = (context: Context, path: string): { from?: Context; rest: string[] } => {
    const segments = path.split('.');
    let from: Context = context;
    let at = 0;
    for (; segments[at] === '$root' || segments[at] === '$parent'; at++) {
      const next = segments[at] === '$root' ? from.root : from.item?.parent;
      if (!next) return { rest: segments };
      from = next;
    }
    // A long path read for many items is work.
    if (path.length > 100) formatting.spend(Math.floor(path.length / 100));
    return { from, rest: segments.slice(at) };
  };

  /** A path from the top of the payload, for messages. */
  const full = (context: Context, path: string): string => {
    const { from, rest } = locate(context, path);
    const written = rest.join('.');
    if (!from?.item || written.startsWith('$')) return written || path;
    return written ? `${from.item.path}.${written}` : from.item.path;
  };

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
    const { from, rest } = locate(context, path);
    const missing = () => renderError('data.required', full(context, path));
    if (!from) throw missing();
    const [name, ...more] = rest;
    // `$root` or `$parent` alone is the data there.
    if (name === undefined) return { value: from.scope.data as Value, computed: false };
    if (POSITIONS.has(name)) {
      if (!from.item || more.length > 0) throw missing();
      const { index, count } = from.item;
      if (name === '$first') return { value: index === 0, computed: false };
      if (name === '$last') return { value: index === count - 1, computed: false };
      const number = Decimal.of(BigInt(name === '$index' ? index : count));
      return { value: number, computed: false };
    }
    const within = rest.join('.');
    // Computed names are the document's: inside an item a bare name is the item's.
    let value = from.scope.computed?.(name);
    if (value === undefined) {
      return { value: read(from, from.scope.data, within), computed: false };
    }
    if (more.length > 0) {
      if (value instanceof Decimal) throw missing();
      value = read(from, { [name]: value as JsonValue }, within);
    }
    return { value, computed: true };
  };

  let taken = 0;
  const take = (items: number, path: string) => {
    taken += items;
    if (taken > MOST_ITEMS) throw renderError('render.item_limit', path);
  };
  // Each condition and key is read once, however many copies ask it.
  const parsed = new Map<string, Expression>();
  const parse = (source: string): Expression => {
    let found = parsed.get(source);
    if (!found) {
      found = parseExpression(source);
      parsed.set(source, found);
    }
    return found;
  };
  const reader = (context: Context): Values => {
    // The data does not change, and blocks ask again for what they have shown. Made on first use,
    // as most copies format nothing.
    let shown: Map<string, string> | undefined;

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
        shown ??= new Map();
        let text = shown.get(key);
        if (text === undefined) {
          text = textAt(path, format);
          shown.set(key, text);
        }
        return text;
      },
      list,
      number(path) {
        return guarded(path, () => {
          const { value } = find(context, path);
          if (value === null || value === undefined) return null;
          if (value instanceof Decimal) return value;
          if (typeof value === 'number') return Decimal.fromNumber(value);
          throw renderError('data.type', full(context, path), 'A number is wanted.');
        });
      },
      take,
      work(steps, path) {
        guarded(path, () => formatting.spend(steps));
      },
      condition(source, path) {
        return guarded(path, () => holds(parse(source), context.scope));
      },
      eachItem(binding) {
        return this.items(binding, {}, binding).map((make) => make());
      },
      items(binding, { where, sortBy }, path, count = true) {
        const found = list(binding);
        if (count) take(found.length, path);
        return guarded(path, () => {
          // Each item is work, even for a repeat that asks nothing of it.
          formatting.spend(found.length);
          const condition = where === undefined ? undefined : parse(where);
          const order = sortBy === undefined ? undefined : parse(sortBy);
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
          return kept.map(
            ({ data, original }, index) =>
              () =>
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
