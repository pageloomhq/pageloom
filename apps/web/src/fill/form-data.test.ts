import { describe, expect, test } from 'bun:test';
import { appendAt, getAt, removeAt, segmentsOf, setAt } from './form-data';

describe('form data by path', () => {
  test('paths become segments', () => {
    expect(segmentsOf('orders[1].items[0].qty')).toEqual(['orders', 1, 'items', 0, 'qty']);
    expect(segmentsOf('')).toEqual([]);
  });

  test('values are read, set as copies, and taken out with undefined', () => {
    const data = { customer: { name: 'Ann' }, items: [{ qty: 1 }] };
    expect(getAt(data, 'items[0].qty')).toBe(1);
    expect(getAt(data, 'items[3].qty')).toBeUndefined();
    const next = setAt(data, 'items[0].price', 4);
    expect(next).toEqual({ customer: { name: 'Ann' }, items: [{ qty: 1, price: 4 }] });
    expect(data.items[0]).toEqual({ qty: 1 });
    expect(setAt(data, 'customer.name', undefined)).toEqual({ customer: {}, items: [{ qty: 1 }] });
    expect(setAt({}, 'a.b', 'x')).toEqual({ a: { b: 'x' } });
  });

  test('items are added and removed', () => {
    const data = { items: [{ qty: 1 }, { qty: 2 }] };
    expect(removeAt(data, 'items', 0)).toEqual({ items: [{ qty: 2 }] });
    expect(appendAt(data, 'items', {})).toEqual({ items: [{ qty: 1 }, { qty: 2 }, {}] });
    expect(appendAt({}, 'tags', 'x')).toEqual({ tags: ['x'] });
  });
});
