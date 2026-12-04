import { describe, expect, test } from 'bun:test';
import type { JsonValue } from '../model/types';
import { createCalculations, MAX_COMPUTED_DEPTH } from './computed';
import { Decimal } from './decimal';
import { ExpressionError } from './error';
import { parseExpression } from './parse';
import { outerNames } from './uses';

const data = {
  items: [
    { qty: 2, price: 0.1 },
    { qty: 1, price: 0.2 },
  ],
  rate: 0.18,
  grandTotal: 999,
};
const computed = {
  subtotal: 'sum(items, qty * price)',
  tax: 'round(subtotal * rate, 2)',
  grandTotal: 'subtotal + tax',
  share: 'sum(items, qty * price / $root.subtotal)',
  doubled: 'sum(items, $parent.tax)',
};

const run = (source: string, calculated = computed, input: JsonValue = data) => {
  const value = createCalculations(calculated, input).evaluate(parseExpression(source));
  return value instanceof Decimal ? value.toString() : value;
};

describe('computed values', () => {
  test('are worked out from the data and from each other', () => {
    expect(run('subtotal')).toBe('0.4');
    expect(run('tax')).toBe('0.07');
    expect(run('grandTotal')).toBe('0.47');
    expect(run('share')).toBe('1');
    expect(run('doubled')).toBe('0.14');
  });

  test('stand before a payload value of the same name, however it is asked for', () => {
    for (const source of ['grandTotal', '$root.grandTotal', '$root["grandTotal"]']) {
      expect(run(source)).toBe('0.47');
    }
    expect(run('sum(items, $root.grandTotal)')).toBe('0.94');
  });

  test('are seen inside a list only by way of the outermost scope', () => {
    expect(() => run('sum(items, subtotal)')).toThrow(ExpressionError);
  });

  test('leave other names to the data, even those objects inherit', () => {
    expect(run('rate')).toBe('0.18');
    expect(() => run('constructor')).toThrow(ExpressionError);
  });

  test('are worked out once, within one budget', () => {
    const calculations = createCalculations(computed, data);
    const read = parseExpression('subtotal');
    calculations.evaluate(read);
    const left = calculations.budget.steps;
    calculations.evaluate(read);
    expect(left - calculations.budget.steps).toBe(1);
  });

  test('report cycles and chains too deep, and can be asked again', () => {
    expect(() => run('a', { a: 'b', b: 'a' } as never)).toThrow('cycle');
    const chain = Object.fromEntries(
      Array.from({ length: 100 }, (_, i) => [`c${i}`, i === 99 ? '1' : `c${i + 1}`]),
    );
    expect(() => run('c0', chain as never)).toThrow('too deep');
    expect(run(`c${100 - MAX_COMPUTED_DEPTH}`, chain as never)).toBe('1');
  });

  test('name the computed value that failed, not the one that asked for it', () => {
    const calculations = { x: 'y + 1', y: '1 + name' };
    try {
      run('x', calculations as never, { name: 'text' });
      throw new Error('no error');
    } catch (error) {
      expect((error as ExpressionError).path).toBe('computed.y');
    }
  });

  test('tell which outer names an expression asks for', () => {
    const names = (source: string) => outerNames(parseExpression(source));
    expect(names('a + round(b, c) + (d ? e : f)')).toEqual(['a', 'b', 'c', 'd', 'e', 'f']);
    expect(names('sum(l, inner + $root.g + $parent.h)')).toEqual(['l', 'g', 'h']);
    expect(names('sum(l, sum(m, $parent.n))')).toEqual(['l']);
  });
});
