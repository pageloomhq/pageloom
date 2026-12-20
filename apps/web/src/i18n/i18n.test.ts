import { describe, expect, test } from 'bun:test';
import { catalogue, messagesInCode, valuesOf } from '../../scripts/i18n';
import { format, LOCALES } from './index';

describe('format', () => {
  test('fills values and plurals', () => {
    expect(format('Hello {name}', { name: 'Ann' })).toBe('Hello Ann');
    const files = '{count, plural, =0 {No files} one {# file} other {# files}}';
    expect(format(files, { count: 0 })).toBe('No files');
    expect(format(files, { count: 1 })).toBe('1 file');
    expect(format(files, { count: 1200 })).toBe('1,200 files');
    expect(
      format('{n, plural, one {# day left for {who}} other {# days left for {who}}}', {
        n: 2,
        who: 'Ann',
      }),
    ).toBe('2 days left for Ann');
  });

  test('uses the language’s plural rules and leaves unknown values', () => {
    const ar = new Intl.PluralRules('ar');
    const msg = '{n, plural, zero {zero} one {one} two {two} few {few} many {many} other {other}}';
    expect([0, 1, 2, 3, 11, 100].map((n) => format(msg, { n }, ar))).toEqual([
      'zero',
      'one',
      'two',
      'few',
      'many',
      'other',
    ]);
    expect(format('Hi {missing}')).toBe('Hi {missing}');
  });
});

describe('catalogues', () => {
  const { messages, clashes } = messagesInCode();
  test('each key has one English text', () => {
    expect(clashes).toEqual([]);
    expect(messages.size).toBeGreaterThan(0);
  });
  for (const locale of LOCALES.filter((l) => l.id !== 'en')) {
    test(`${locale.id} translates every message with the same values`, () => {
      const have = catalogue(locale.id);
      expect([...messages.keys()].filter((key) => !(key in have))).toEqual([]);
      expect(Object.keys(have).filter((key) => !messages.has(key))).toEqual([]);
      const wrong = [...messages].filter(
        ([key, english]) => valuesOf(english).join() !== valuesOf(have[key] ?? '').join(),
      );
      expect(wrong.map(([key]) => key)).toEqual([]);
    });
  }
});
