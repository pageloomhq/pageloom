import { describe, expect, test } from 'bun:test';
import { Decimal, type Format, type Value } from '@pageloom/core';
import fc from 'fast-check';
import { RenderError } from '../render/error';
import { formatValue } from './format-value';

const number = (text: string) => Decimal.parse(text) as Decimal;
const run = (value: Value, format: Format) => formatValue(value, format, 'f');
const spaces = (text: string) => text.replace(/\s/gu, ' ');

describe('formats', () => {
  test('keep numbers exact', () => {
    expect(run(number('12345678901234567890.123456789'), 'number')).toBe(
      '12,345,678,901,234,567,890.123456789',
    );
    expect(run(number('9007199254740993'), 'integer')).toBe('9,007,199,254,740,993');
    expect(run(number('2.675'), { type: 'number', decimals: 2 })).toBe('2.68');
    expect(run(number('-2.675'), { type: 'number', decimals: 2 })).toBe('-2.68');
    expect(run(number('2.5'), 'integer')).toBe('3');
    expect(run(number('7'), { type: 'number', decimals: 2 })).toBe('7.00');
  });

  test('write money and percentages', () => {
    const inr: Format = { type: 'currency', currency: 'INR', locale: 'en-IN' };
    expect(run(number('1234567.5'), inr)).toBe('₹12,34,567.50');
    expect(run(number('1000'), { type: 'currency', currency: 'JPY' })).toBe('¥1,000');
    expect(run(number('-0.001'), { type: 'currency', currency: 'USD' })).toBe('$0.00');
    expect(run(number('0.175'), 'percent')).toBe('17.5%');
    expect(run(number('0.175'), { type: 'percent', decimals: 0 })).toBe('18%');
    expect(spaces(run(number('1.5'), { type: 'number', locale: 'de-DE' }))).toBe('1,5');
  });

  test('write dates and times as they were written, in any offset', () => {
    expect(run('2026-01-05', 'date')).toBe('Jan 5, 2026');
    expect(run('2026-01-05T23:30:00-11:00', 'date')).toBe('Jan 5, 2026');
    expect(run('2026-01-05T00:30+05:30', { type: 'date', dateStyle: 'short' })).toBe('1/5/26');
    expect(spaces(run('2026-01-05T14:30:15.5Z', 'time'))).toBe('2:30 PM');
    expect(spaces(run('2026-01-05T09:05', 'dateTime'))).toBe('Jan 5, 2026, 9:05 AM');
    expect(run('0099-03-01', { type: 'date', locale: 'en-GB' })).toBe('1 Mar 99');
  });

  test('write text and lists', () => {
    expect(run(number('1.50'), 'text')).toBe('1.5');
    expect(run(true, 'text')).toBe('true');
    expect(run(['a', 2, null], 'join')).toBe('a, 2, ');
    expect(run(['a', 'b'], { type: 'join', separator: ' · ' })).toBe('a · b');
  });

  test('write nothing for nothing', () => {
    for (const type of ['text', 'number', 'date', 'join'] as const) {
      expect(run(null, type)).toBe('');
    }
  });

  test.each<[Value, Format]>([
    ['12.50', 'number'],
    [true, 'number'],
    [number('1'), 'date'],
    ['2026-02-30', 'date'],
    ['2026-13-01', 'date'],
    ['0000-01-01', 'date'],
    ['05/01/2026', 'date'],
    ['2026-01-05', 'time'],
    ['2026-01-05T24:00', 'dateTime'],
    ['2026-01-05T10:00+99:00', 'dateTime'],
    ['2026-01-05 10:00', 'dateTime'],
    ['2026-01-05T10:00junk', 'dateTime'],
    ['a', 'join'],
    [[{ a: 1 }], 'join'],
    [{ a: 1 }, 'text'],
  ])('refuse %p as %p', (value, format) => {
    expect(() => run(value, format)).toThrow('data.type');
  });

  test.each<[Format, string]>([
    ['currency', 'template.format'],
    [{ type: 'currency', currency: 'rupees' }, 'template.format'],
    [{ type: 'number', decimals: 21 }, 'template.format'],
    [{ type: 'number', decimals: 1.5 }, 'template.format'],
    [{ type: 'number', locale: 'xx-nowhere-' }, 'template.format'],
    [{ type: 'integer', decimals: 2 }, 'template.format'],
    [{ type: 'text', locale: 'en-US' }, 'template.format'],
    ['amountInWords', 'render.unsupported'],
  ])('refuse the format %p', (format, code) => {
    expect(() => run(number('1'), format)).toThrow(code);
  });

  test('never fail but with their own error, whatever the text', () => {
    fc.assert(
      fc.property(fc.string({ maxLength: 40 }), (text) => {
        try {
          run(`2026-01-05T${text}`, 'dateTime');
          run(text, 'date');
        } catch (error) {
          expect(error).toBeInstanceOf(RenderError);
        }
      }),
      { seed: 36 },
    );
  });

  test('bound what a joined list may become, before building it', () => {
    const list = Array.from({ length: 100_000 }, () => 'x');
    const separator = ' '.repeat(100_000);
    expect(() => run(list, { type: 'join', separator })).toThrow('data.too_long');
    expect(() => run('x'.repeat(100_001), 'text')).toThrow('data.too_long');
  });

  test('report a format that cannot work even for no value', () => {
    expect(() => run(null, 'currency')).toThrow('template.format');
    expect(() => run(null, { type: 'date', locale: 'xx-nowhere-' })).toThrow('template.format');
  });

  test('make each formatter once, and count joined text as work', () => {
    let steps = 0;
    const shared = { formatters: new Map(), spend: (more: number) => (steps += more) };
    for (let i = 0; i < 3; i++) formatValue(number(`${i}`), 'number', 'f', shared);
    expect(shared.formatters.size).toBe(1);
    formatValue(['a', 'b'], 'join', 'f', shared);
    expect(steps).toBe(3);
  });
});
