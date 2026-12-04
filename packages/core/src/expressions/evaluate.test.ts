import { describe, expect, test } from 'bun:test';
import fc from 'fast-check';
import type { JsonValue } from '../model/types';
import { Decimal } from './decimal';
import { ExpressionError } from './error';
import { evaluate, type Value } from './evaluate';
import { parseExpression } from './parse';

const data = {
  qty: 3,
  price: 0.1,
  total: 120,
  paid: false,
  name: 'Ada',
  due: '2026-01-31',
  discount: null,
  customer: { 'full name': 'Ada L', tags: ['a', 'b'] },
  items: [
    { qty: 1, price: 0.1, taxed: true },
    { qty: 2, price: 0.2, taxed: false },
    { qty: 3, price: null, taxed: true },
  ],
  orders: [{ rate: 2, lines: [{ n: 1 }, { n: 2 }] }],
};

const plain = (value: Value): unknown => (value instanceof Decimal ? value.toString() : value);
const run = (source: string, input: JsonValue = data) =>
  plain(evaluate(parseExpression(source), { data: input }));
const failure = (source: string, input: JsonValue = data) => {
  try {
    run(source, input);
  } catch (error) {
    if (error instanceof ExpressionError) return error.code;
    throw error;
  }
  return 'no error';
};

describe('expressions', () => {
  test.each([
    ['0.1 + 0.2', '0.3'],
    ['0.1 + 0.2 == 0.3', true],
    ['qty * price', '0.3'],
    ['1 - 0.9', '0.1'],
    ['10 / 4', '2.5'],
    ['1 / 3', '0.33333333333333333333'],
    ['2 / 3', '0.66666666666666666667'],
    ['-2 / 3', '-0.66666666666666666667'],
    ['7 % 3', '1'],
    ['-7 % 3', '-1'],
    ['1.5e3', '1500'],
    ['.5 + 5.', '5.5'],
    ['2 + 3 * 4', '14'],
    ['(2 + 3) * 4', '20'],
    ['-(qty)', '-3'],
  ])('works out %s', (source, expected) => {
    expect(run(source)).toBe(expected);
  });

  test.each([
    ['total > 0 and not paid', true],
    ['total > 0 && paid', false],
    ['paid or total >= 120', true],
    ['!paid || missing', true],
    ['paid and missing', false],
    ['discount == null', true],
    ['qty != 3', false],
    ['name == "Ada"', true],
    ['qty == "3"', false],
    ['due < "2026-02-01"', true],
    ['discount or true', true],
  ])('decides %s', (source, expected) => {
    expect(run(source)).toBe(expected);
  });

  test.each([
    ['customer.tags[1]', 'b'],
    ['customer["full name"]', 'Ada L'],
    ['items[0].price', '0.1'],
    ['qty > 2 ? "many" : "few"', 'many'],
    ['sum(items, qty * (price == null ? 0 : price))', '0.5'],
    ['count(items)', '3'],
    ['count(items, taxed)', '2'],
    ['count(customer.tags)', '2'],
    ['sum(items, price)', '0.3'],
    ['min(items, qty)', '1'],
    ['max(items, qty)', '3'],
    ['avg(items, price)', '0.15'],
    ['sum(items, $index)', '3'],
    ['count(items, $first or $last)', '2'],
    ['sum(items, $count)', '9'],
    ['sum(items, $parent.qty)', '9'],
    ['sum(orders, sum(lines, n * $parent.rate))', '6'],
    ['sum(orders, sum(lines, $root.qty))', '6'],
    ['round(2.345, 2)', '2.35'],
    ['round(-2.5)', '-3'],
    ['floor(-1.2)', '-2'],
    ['ceil(1.2)', '2'],
    ['abs(-4)', '4'],
  ])('reads and totals %s', (source, expected) => {
    expect(run(source)).toBe(expected);
  });

  test('gives empty lists a total and no least, most or average', () => {
    expect(run('sum(l)', { l: [] })).toBe('0');
    for (const name of ['min', 'max', 'avg']) expect(run(`${name}(l)`, { l: [] })).toBeNull();
  });

  test.each([
    ['qty +', 'expr.syntax'],
    ['', 'expr.syntax'],
    ['a, b', 'expr.syntax'],
    ['a b', 'expr.syntax'],
    ['this', 'expr.syntax'],
    ['[1]', 'expr.syntax'],
    ['2 ** 3', 'expr.syntax'],
    ['1 | 2', 'expr.syntax'],
    ['a ?? b', 'expr.syntax'],
    ['a === b', 'expr.syntax'],
    ['~1', 'expr.syntax'],
    ['a = 1', 'expr.syntax'],
    ['$other', 'expr.syntax'],
    ['alert(1)', 'expr.syntax'],
    ['name.toString()', 'expr.syntax'],
    ['sum()', 'expr.syntax'],
    ['a,', 'expr.syntax'],
    [',a', 'expr.syntax'],
    [';a', 'expr.syntax'],
    ['a;;;', 'expr.syntax'],
    ['(a,,,)', 'expr.syntax'],
    ['(a, b)', 'expr.syntax'],
    ['1()', 'expr.syntax'],
    ['a > 1 ()', 'expr.syntax'],
    ['sum(a b)', 'expr.syntax'],
    ['sum(a,)', 'expr.syntax'],
    ['a[b, c]', 'expr.syntax'],
    ['not', 'expr.syntax'],
    ['a and', 'expr.syntax'],
    ['"\\u0041"', 'expr.syntax'],
    ['"s\\x41"', 'expr.syntax'],
    ['1e-41', 'expr.limit'],
    ['abs(1, 2)', 'expr.syntax'],
    ['name + "x"', 'expr.type'],
    ['not qty', 'expr.type'],
    ['qty < name', 'expr.type'],
    ['customer == customer', 'expr.type'],
    ['sum(qty)', 'expr.type'],
    ['discount + 1', 'expr.type'],
    ['round(1, 0.5)', 'expr.type'],
    ['qty.part', 'expr.type'],
    ['1 / 0', 'expr.divide_by_zero'],
    ['1 % 0', 'expr.divide_by_zero'],
    ['missing', 'data.required'],
    ['discount.part', 'data.required'],
    ['customer.tags[2]', 'data.required'],
    ['customer.tags.length', 'data.required'],
    ['$parent', 'data.required'],
    ['$index', 'data.required'],
    ['1e999', 'expr.limit'],
    [`${'1+'.repeat(600)}1`, 'expr.limit'],
    [`${'-'.repeat(40)}1`, 'expr.limit'],
  ])('refuses %s', (source, code) => {
    expect(failure(source)).toBe(code);
  });

  test('read only what the data itself holds', () => {
    for (const name of ['constructor', '__proto__', 'prototype', 'toString', 'hasOwnProperty']) {
      expect(failure(name)).toBe('data.required');
      expect(failure(`customer.${name}`)).toBe('data.required');
      expect(failure(`customer["${name}"]`)).toBe('data.required');
      expect(failure(`customer.tags["${name}"]`)).toBe('data.required');
    }
    // A property the sender did write is theirs, whatever its name.
    expect(run('__proto__', JSON.parse('{"__proto__": 1}'))).toBe('1');
  });

  test.each([
    ['customer.address.city', 'customer.address'],
    ['items[5].qty', 'items[5]'],
    ['items[0].size', 'items[0].size'],
    ['sum(items, size)', 'items[0].size'],
    ['sum(orders, sum(lines, size))', 'orders[0].lines[0].size'],
    ['sum(orders, sum(lines, $parent.size))', 'orders[0].size'],
    ['sum(orders, $root.size)', 'size'],
    ['items[$root.qty].qty', 'items[3]'],
  ])('names the path that %s misses', (source, path) => {
    try {
      run(source);
      throw new Error('no error');
    } catch (error) {
      expect((error as ExpressionError).path).toBe(path);
    }
  });

  test('keeps escapes and names it knows', () => {
    expect(run('"a\\n\\"b\\\\"')).toBe('a\n"b\\');
    expect(run('a . not', { a: { not: 1 } })).toBe('1');
    expect(run('not (paid) and sum(items, qty) > .5')).toBe(true);
  });

  test('charge for the length of the text they compare', () => {
    const text = 'x'.repeat(1_000_000);
    const input = { s: text, t: `${text}y`, l: Array.from({ length: 200 }, () => 0) };
    for (const source of ['count(l, $root.s < $root.t)', 'count(l, $root.s == $root.s)']) {
      expect(failure(source, input)).toBe('expr.limit');
    }
    expect(run('s < t', input)).toBe(true);
  });

  test('keep numbers given exactly, and round only results', () => {
    expect(failure('n == 0', { n: 1e-41 })).toBe('expr.limit');
    expect(run('n > 0', { n: 1e-40 })).toBe(true);
    const tiny = '0.000000000000000000000000000001';
    expect(run(`${tiny} * ${tiny}`)).toBe('0');
    expect(run('0.5 * 0.0000000000000000000000000000000000000001')).toBe(
      '0.0000000000000000000000000000000000000001',
    );
  });

  test('divide by negative numbers by the same rules', () => {
    expect(run('-7 / -2')).toBe('3.5');
    expect(run('7 % -3')).toBe('1');
    expect(run('-2 / -3')).toBe('0.66666666666666666667');
  });

  test('bind not tighter than comparison', () => {
    expect(run('not paid == true')).toBe(true);
  });

  test('limit the number of parts, however shallow', () => {
    const tree = (depth: number): string =>
      depth === 0 ? '1' : `(${tree(depth - 1)}+${tree(depth - 1)})`;
    expect(run(tree(7))).toBe('128');
    expect(failure(tree(8))).toBe('expr.limit');
  });

  test('repeats no value in its message', () => {
    expect(() => run('secret + 1', { secret: 'token-123' })).not.toThrow('token-123');
  });

  test('stop work that grows with the square of the data and beyond', () => {
    const input = { l: Array.from({ length: 2000 }, () => 1) };
    expect(failure('sum(l, sum($root.l))', input)).toBe('expr.limit');
  });

  test('share one budget between expressions', () => {
    const budget = { steps: 5 };
    const expression = parseExpression('1 + 1');
    evaluate(expression, { data: {} }, budget);
    expect(() => evaluate(expression, { data: {} }, budget)).toThrow('too much work');
  });

  test('count items without reading them', () => {
    expect(run('count(l)', { l: [2 ** 60, { a: 1 }] })).toBe('2');
  });

  test('refuse nesting without end', () => {
    expect(['expr.syntax', 'expr.limit']).toContain(failure('('.repeat(999)));
  });

  test('refuse numbers that cannot have arrived exactly', () => {
    expect(failure('n', { n: 2 ** 60 })).toBe('expr.limit');
    expect(failure('n * n * n * n * n * n * n', { n: 9e15 })).toBe('expr.limit');
  });

  test('never fail but with their own error, whatever is written', () => {
    const parts = [
      'a',
      '1',
      '.',
      '(',
      ')',
      '[',
      ']',
      '+',
      '-',
      '*',
      '/',
      '?',
      ':',
      ',',
      ' ',
      '"',
      'not',
      'and',
      'sum',
      '$root',
      '==',
      '!',
      'e',
      'this',
    ];
    const written = fc.oneof(
      fc.string({ maxLength: 60 }),
      fc.array(fc.constantFrom(...parts), { maxLength: 40 }).map((found) => found.join('')),
    );
    fc.assert(
      fc.property(written, (source) => {
        failure(source, { a: [1, 2] });
      }),
      { seed: 34, numRuns: 3000 },
    );
  });
});

describe('decimals', () => {
  const whole = fc.bigInt({ min: -(10n ** 30n), max: 10n ** 30n });
  const decimal = fc.tuple(whole, fc.integer({ min: 0, max: 10 })).map((p) => Decimal.of(...p));

  test('are written one way, and read back as they are', () => {
    fc.assert(
      fc.property(decimal, (value) => {
        expect(Decimal.parse(value.toString())?.compare(value)).toBe(0);
        expect(value.toString().includes('e')).toBe(false);
      }),
      { seed: 35 },
    );
  });

  test('add and multiply exactly, in any order', () => {
    fc.assert(
      fc.property(decimal, decimal, decimal, (a, b, c) => {
        const text = (value: Decimal) => value.toString();
        expect(text(a.add(b).add(c))).toBe(text(c.add(b).add(a)));
        expect(text(a.add(b).subtract(b))).toBe(text(a));
        expect(text(a.multiply(b.add(c)))).toBe(text(a.multiply(b).add(a.multiply(c))));
      }),
      { seed: 36 },
    );
  });

  test('read numbers of the data as their sender wrote them', () => {
    expect(Decimal.fromNumber(0.1).toString()).toBe('0.1');
    expect(Decimal.fromNumber(1e-7).toString()).toBe('0.0000001');
    expect(Decimal.fromNumber(-1234.5).toString()).toBe('-1234.5');
    expect(() => Decimal.fromNumber(Number.NaN)).toThrow('finite');
  });
});
