// Works out a parsed expression against data (adr/0034). Only the data's own properties are read,
// nothing is called but the functions here, and the work done is bounded.
import type { JsonValue } from '../model/types';
import { Decimal } from './decimal';
import { ExpressionError } from './error';
import type { BinaryOperator, Expression, FunctionName } from './parse';

/** Where names are looked up: the data, or an item of a list within it. */
export interface Scope {
  data: JsonValue;
  parent?: Scope;
  /** Set for an item of a list: its place from zero, and the length of the list. */
  item?: { index: number; count: number };
  /** Where `data` stands in the payload, such as `orders[1]`, for messages. */
  path?: string;
  /**
   * The template's computed values, of the outermost scope only. A computed name stands before the
   * data's own, so a payload cannot set what the template works out. Undefined for other names.
   */
  computed?: (name: string) => Value | undefined;
}

/** The work left, which several expressions may share. */
export interface Budget {
  steps: number;
}

export const MAX_STEPS = 1_000_000;
// Characters of text compared or looked up for each step.
const CHARACTERS_A_STEP = 100;

/** A number, text, true or false, nothing, or a list or object of the data. */
export type Value = Decimal | string | boolean | null | JsonValue[] | { [key: string]: JsonValue };

const wrongType = (detail: string) => new ExpressionError('expr.type', detail);

/** A value of the data as expressions see it: numbers are exact decimals. */
const fromData = (value: JsonValue): Value =>
  typeof value === 'number' ? Decimal.fromNumber(value) : value;

const isObject = (value: unknown): value is { [key: string]: JsonValue } =>
  typeof value === 'object' &&
  value !== null &&
  !Array.isArray(value) &&
  !(value instanceof Decimal);

/** A name or a place in a list, added to a path. */
function joined(path: string, part: string, isIndex: boolean): string {
  if (isIndex) return `${path}[${part}]`;
  return path === '' ? part : `${path}.${part}`;
}

function toNumber(value: Value): Decimal {
  if (value instanceof Decimal) return value;
  throw wrongType('A number was expected.');
}

/** True or false. Nothing counts as false. */
function toBoolean(value: Value): boolean {
  if (typeof value === 'boolean') return value;
  if (value === null) return false;
  throw wrongType('True or false was expected.');
}

function equal(left: Value, right: Value): boolean {
  if (left === null || right === null) return left === right;
  if (typeof left === 'object' || typeof right === 'object') {
    if (left instanceof Decimal && right instanceof Decimal) return left.compare(right) === 0;
    const holder = (value: Value) => Array.isArray(value) || isObject(value);
    if (holder(left) || holder(right)) throw wrongType('Lists and objects cannot be compared.');
  }
  return left === right;
}

/** Numbers by size; text by its UTF-16 units, which gives ISO dates their order. */
function order(left: Value, right: Value): number {
  if (left instanceof Decimal && right instanceof Decimal) return left.compare(right);
  if (typeof left === 'string' && typeof right === 'string') {
    return left < right ? -1 : left > right ? 1 : 0;
  }
  throw wrongType('Two numbers or two texts were expected.');
}

const ARITHMETIC = {
  '+': 'add',
  '-': 'subtract',
  '*': 'multiply',
  '/': 'divide',
  '%': 'remainder',
} as const;

export function evaluate(
  expression: Expression,
  scope: Scope,
  budget: Budget = { steps: MAX_STEPS },
): Value {
  const spend = (steps: number) => {
    budget.steps -= steps;
    if (budget.steps < 0) throw new ExpressionError('expr.limit', 'It takes too much work.');
  };

  /** The work of reading text, which grows with its length. */
  const read = (length: number) => spend(Math.floor(length / CHARACTERS_A_STEP));

  /** Where in the payload an expression reads from, worked out only when something is wrong. */
  const pathOf = (node: Expression, at: Scope): string => {
    if (node.kind === 'name') {
      if (node.name === '$root') return '';
      if (node.name === '$parent') return at.parent?.path ?? '';
      return joined(at.path ?? '', node.name, false);
    }
    if (node.kind !== 'member') return '?';
    const key = run(node.key, at);
    const isIndex = key instanceof Decimal;
    return joined(pathOf(node.object, at), String(key), isIndex);
  };

  const missing = (node: Expression, at: Scope) =>
    new ExpressionError('data.required', undefined, pathOf(node, at));

  const named = (node: Expression & { kind: 'name' }, at: Scope): Value => {
    const { name } = node;
    if (name === '$root') {
      let top = at;
      while (top.parent) top = top.parent;
      return fromData(top.data);
    }
    if (name === '$parent') {
      if (!at.parent) throw missing(node, at);
      return fromData(at.parent.data);
    }
    if (name.startsWith('$')) return position(name, node, at, at);
    const found = at.computed?.(name);
    if (found !== undefined) return found;
    if (!isObject(at.data) || !Object.hasOwn(at.data, name)) throw missing(node, at);
    return fromData(at.data[name] as JsonValue);
  };

  /** The scope that `$root` or `$parent` stands for, if the expression is one of them. */
  const scopeNamed = (node: Expression, at: Scope): Scope | undefined => {
    // `$parent.$parent` is the scope above the parent's.
    if (node.kind === 'member') {
      const { key } = node;
      if (key.kind !== 'literal' || key.value !== '$parent') return undefined;
      return scopeNamed(node.object, at)?.parent;
    }
    if (node.kind !== 'name') return undefined;
    if (node.name === '$parent') return at.parent;
    if (node.name !== '$root') return undefined;
    let top = at;
    while (top.parent) top = top.parent;
    return top;
  };

  const POSITIONS = new Set(['$index', '$first', '$last', '$count']);

  /** The place of a scope's item in its list. */
  const position = (name: string, node: Expression, of: Scope, at: Scope): Value => {
    if (!of.item) throw missing(node, at);
    const { index, count } = of.item;
    if (name === '$index') return Decimal.of(BigInt(index));
    if (name === '$count') return Decimal.of(BigInt(count));
    return name === '$first' ? index === 0 : index === count - 1;
  };

  const member = (node: Expression & { kind: 'member' }, at: Scope): Value => {
    const key = run(node.key, at);
    const from = scopeNamed(node.object, at);
    if (from && typeof key === 'string') {
      if (POSITIONS.has(key)) return position(key, node, from, at);
      if (key === '$parent') {
        if (!from.parent) throw missing(node, at);
        return fromData(from.parent.data);
      }
    }
    const computed = from?.computed;
    if (computed && typeof key === 'string') {
      const found = computed(key);
      if (found !== undefined) return found;
    }
    const object = run(node.object, at);
    if (typeof key !== 'string' && !(key instanceof Decimal)) {
      throw wrongType('A name or a place in a list was expected.');
    }
    const text = String(key);
    read(text.length);
    if (Array.isArray(object)) {
      // Only items: a list has other properties of its own, such as `length`.
      const index = key instanceof Decimal && key.places === 0 ? Number(text) : -1;
      if (index < 0 || index >= object.length) throw missing(node, at);
      return fromData(object[index] as JsonValue);
    }
    if (object === null) throw missing(node, at);
    if (!isObject(object)) throw wrongType('Only objects and lists have parts.');
    if (!Object.hasOwn(object, text)) throw missing(node, at);
    return fromData(object[text] as JsonValue);
  };

  /** The values of a function's list, each worked out in the item's own scope if asked. */
  const listOf = (expression: Expression, at: Scope): JsonValue[] => {
    const found = run(expression, at);
    if (!Array.isArray(found)) throw wrongType('A list was expected.');
    spend(found.length);
    return found;
  };
  const items = ([list, each]: Expression[], at: Scope): Value[] => {
    const found = listOf(list as Expression, at);
    if (!each) return found.map(fromData);
    let listPath: string | undefined;
    return found.map((data, index) => {
      const item = { index, count: found.length };
      const scope: Scope = { data, parent: at, item };
      // Written out only if something in the item is missing.
      Object.defineProperty(scope, 'path', {
        get: () => {
          listPath ??= pathOf(list as Expression, at);
          return `${listPath}[${index}]`;
        },
      });
      return run(each, scope);
    });
  };

  /** The numbers of a list, leaving out what is nothing. */
  const numbers = (given: Expression[], at: Scope) =>
    items(given, at)
      .filter((value) => value !== null)
      .map(toNumber);

  const call = (name: FunctionName, given: Expression[], at: Scope): Value => {
    const first = () => toNumber(run(given[0] as Expression, at));
    switch (name) {
      case 'count': {
        // Without a condition the items themselves do not matter.
        const found = given[1]
          ? items(given, at).filter(toBoolean)
          : listOf(given[0] as Expression, at);
        return Decimal.of(BigInt(found.length));
      }
      case 'sum':
      case 'avg': {
        const found = numbers(given, at);
        const total = found.reduce((sum, value) => sum.add(value), Decimal.of(0n));
        if (name === 'sum') return total;
        return found.length > 0 ? total.divide(Decimal.of(BigInt(found.length))) : null;
      }
      case 'min':
      case 'max': {
        const sign = name === 'min' ? -1 : 1;
        const [head, ...rest] = numbers(given, at);
        if (!head) return null;
        return rest.reduce((best, value) => (value.compare(best) === sign ? value : best), head);
      }
      case 'round': {
        const value = first();
        const places = given[1] ? toNumber(run(given[1], at)) : Decimal.of(0n);
        if (places.places > 0 || places.units < 0n || places.units > 20n) {
          throw wrongType('Round to between 0 and 20 places.');
        }
        return value.round(Number(places.units));
      }
      case 'floor':
        return first().floor();
      case 'ceil':
        return first().ceil();
      case 'abs':
        return first().abs();
    }
  };

  const binary = (
    operator: BinaryOperator,
    left: Expression,
    right: Expression,
    at: Scope,
  ): Value => {
    // The right side of `and` and `or` is worked out only if it can change the answer.
    if (operator === 'and') return toBoolean(run(left, at)) && toBoolean(run(right, at));
    if (operator === 'or') return toBoolean(run(left, at)) || toBoolean(run(right, at));
    const a = run(left, at);
    const b = run(right, at);
    if (typeof a === 'string' && typeof b === 'string') read(Math.min(a.length, b.length));
    if (operator === '==') return equal(a, b);
    if (operator === '!=') return !equal(a, b);
    if (operator === '<') return order(a, b) < 0;
    if (operator === '<=') return order(a, b) <= 0;
    if (operator === '>') return order(a, b) > 0;
    if (operator === '>=') return order(a, b) >= 0;
    return toNumber(a)[ARITHMETIC[operator]](toNumber(b));
  };

  function run(node: Expression, at: Scope): Value {
    spend(1);
    switch (node.kind) {
      case 'literal':
        return node.value;
      case 'name':
        return named(node, at);
      case 'member':
        return member(node, at);
      case 'not':
        return !toBoolean(run(node.argument, at));
      case 'negate':
        return toNumber(run(node.argument, at)).negate();
      case 'binary':
        return binary(node.operator, node.left, node.right, at);
      case 'choose':
        return run(toBoolean(run(node.test, at)) ? node.yes : node.no, at);
      case 'call':
        return call(node.name, node.arguments, at);
    }
  }

  return run(expression, scope);
}
