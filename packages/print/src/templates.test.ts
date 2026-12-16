import { describe, expect, test } from 'bun:test';
import type { JsonValue } from '@pageloom/core';
import type { PrintWarning } from './errors';
import { applyTemplate, checkData, type Helper } from './templates';

const fill = (
  source: string,
  data: JsonValue,
  extra: { helpers?: Record<string, Helper>; header?: boolean; maxLength?: number } = {},
) => {
  const warnings: PrintWarning[] = [];
  const html = applyTemplate(source, {
    data,
    helpers: extra.helpers ?? {},
    where: 'html',
    warnings,
    maxLength: extra.maxLength ?? 1_000_000,
    ...(extra.header && {
      keep: (content: string) => content === 'page' || content.startsWith('date:'),
      leaveMissing: true,
    }),
  });
  return { html, warnings: warnings.map((w) => w.code) };
};

const refused = (source: string, data: JsonValue = {}) => {
  try {
    fill(source, data);
  } catch (error) {
    const { code, path } = error as { code: string; path?: string };
    return `${code} ${path}`;
  }
  return 'filled';
};

describe('data templates', () => {
  test('paths are escaped; three braces are not; numbers are exact', () => {
    const data = { customer: { name: 'Ann & <Bo>' }, html: '<b>x</b>', total: 0.1 };
    expect(fill('<p>{{customer.name}}</p>', data).html).toBe('<p>Ann &amp; &lt;Bo&gt;</p>');
    expect(fill('{{{html}}}', data).html).toBe('<b>x</b>');
    expect(fill('{{total + 0.2}}', data).html).toBe('0.3');
    expect(fill('{{! a note }}a\\{{b}}', data).html).toBe('a{{b}}');
  });

  test('each, with @index, this, ../ and else', () => {
    const data = { items: [{ n: 'a' }, { n: 'b' }], tags: ['x', 'y'], none: [], cur: '€' };
    expect(fill('{{#each items}}{{@index}}:{{n}}{{../cur}};{{/each}}', data).html).toBe(
      '0:a€;1:b€;',
    );
    expect(fill('{{#each tags}}[{{this}}{{#if @last}}!{{/if}}]{{/each}}', data).html).toBe(
      '[x][y!]',
    );
    expect(fill('{{#each items}}{{this.n}}{{/each}}', data).html).toBe('ab');
    expect(fill('{{#each none}}x{{else}}empty{{/each}}', data).html).toBe('empty');
  });

  test('if and else follow truth: 0, empty text, empty lists and missing values are false', () => {
    const data = { zero: 0, one: 1, empty: '', list: [1], paid: true };
    const test = (cond: string) => fill(`{{#if ${cond}}}y{{else}}n{{/if}}`, data).html;
    expect(
      ['zero', 'one', 'empty', 'list', 'paid', 'nothing', 'one > 0 && paid'].map(test),
    ).toEqual(['n', 'y', 'n', 'y', 'y', 'n', 'y']);
  });

  test('a missing value warns and is left empty; in a header it is left for the placeholders', () => {
    expect(fill('<p>{{missing}}</p>', {})).toEqual({
      html: '<p></p>',
      warnings: ['template.missing_value'],
    });
    const header = fill(
      '{{page}} {{date:YYYY}} {{club}} {{name}}',
      { name: 'Co-op' },
      { header: true },
    );
    expect(header).toEqual({ html: '{{page}} {{date:YYYY}} {{club}} Co-op', warnings: [] });
  });

  test('helpers: built-in formats, the caller’s own, and those not built yet', () => {
    const data = { total: 1234.5, day: '2027-01-31', name: 'Ann' };
    const helpers = {
      shout: (text: unknown) => `${String(text)}!`,
      half: (n: unknown) => String(Number(n) / 2),
    };
    const out = (source: string) => fill(source, data, { helpers });
    expect(out('{{formatCurrency total "EUR"}}').html).toBe('€1,234.50');
    expect(out('{{formatCurrency total "EUR" "de-DE"}}').html).toBe('1.234,50\u00a0€');
    expect(out('{{formatNumber total 2}}').html).toBe('1,234.50');
    expect(out('{{formatDate day "long"}}').html).toBe('January 31, 2027');
    expect(out('{{upper name}} {{lower "ABC"}}').html).toBe('ANN abc');
    expect(out('{{shout name}} {{half total}}').html).toBe('Ann! 617.25');
    expect(out('{{amountInWords total}}')).toEqual({ html: '', warnings: ['print.not_supported'] });
    expect(out('{{qr "a&\\"b"}}').html).toBe('<pageloom-qr value="a&amp;&quot;b"></pageloom-qr>');
    expect(out('{{barcode name "code128"}}').html).toBe(
      '<pageloom-barcode value="Ann" symbology="code128"></pageloom-barcode>',
    );
    expect(out('{{shout <b>}}'.replace('<b>', '"<b>"')).html).toBe('&lt;b&gt;!');
  });

  test('mistakes in the template or the data are errors with a place', () => {
    expect(refused('{{#each items}}x')).toBe('html.parse_error html');
    expect(refused('{{/if}}')).toBe('html.parse_error html');
    expect(refused('{{#with x}}{{/with}}')).toBe('html.parse_error html');
    expect(refused('{{a +}}')).toBe('html.parse_error html');
    expect(refused('{{name')).toBe('html.parse_error html');
    expect(refused('{{list}}', { list: [1] })).toBe('print.invalid_options data');
    expect(refused('{{#each name}}{{/each}}', { name: 'x' })).toBe('print.invalid_options data');
    expect(refused('{{formatCurrency n}}', { n: 1 })).toBe('html.parse_error html');
    expect(refused('{{formatDate n}}', { n: 1 })).toBe('print.invalid_options data');
  });

  test('the result is bounded; the data must be JSON', () => {
    const data = { items: Array.from({ length: 100 }, () => 'x'.repeat(100)) };
    expect(() => fill('{{#each items}}{{this}}{{/each}}', data, { maxLength: 5000 })).toThrow(
      'over the limit',
    );
    expect(() => checkData({ a: [1, () => 1] })).toThrow('data.a[1]');
    expect(() => checkData({ when: new Date(0) })).toThrow('data.when');
    expect(() => checkData({ n: Number.NaN })).toThrow('data.n');
    expect(checkData({ a: [1, 'x', null, { b: true }] })).toEqual({
      a: [1, 'x', null, { b: true }],
    });
  });
});
