import { describe, expect, test } from 'bun:test';
import fc from 'fast-check';
import { RenderError } from '../render/error';
import { linkAddress } from './link';

describe('link addresses', () => {
  test('are kept as written where they can be', () => {
    for (const url of [
      'https://example.com/a?b=1&c=%20#d',
      'HTTP://example.com',
      'mailto:a@example.com?subject=x',
      'tel:+15550100',
    ]) {
      expect(linkAddress(url)).toBe(url);
    }
  });

  test('percent-encode what is not allowed as it is', () => {
    expect(linkAddress('https://example.com/a b/é/<x>')).toBe(
      'https://example.com/a%20b/%C3%A9/%3Cx%3E',
    );
    expect(linkAddress('https://example.com/{}?a=\\')).toBe('https://example.com/%7B%7D?a=%5C');
  });

  test('refuse other schemes, nothing, controls, halves of characters and great length', () => {
    for (const url of [
      'javascript:alert(1)',
      ' https://example.com',
      'file:///etc/passwd',
      'data:text/html,x',
      'example.com',
      '',
      'https:',
      'https://a\nb',
      'https://a\u0000',
      'https://a\u0085',
      'https://a\ud800',
      `https://${'a'.repeat(2048)}`,
      `https://${'é'.repeat(500)}`,
    ]) {
      expect(() => linkAddress(url)).toThrow(RenderError);
    }
  });

  test('refuse a backslash before the query, which would change where they lead', () => {
    for (const url of ['https://good.example\\@evil.example/', 'http://a.test/b\\c']) {
      expect(() => linkAddress(url)).toThrow('backslash');
    }
    expect(linkAddress('https://a.test/#\\')).toBe('https://a.test/#%5C');
  });

  test('do not repeat the address in the message', () => {
    expect(() => linkAddress('ftp://secret-token')).not.toThrow('secret-token');
  });

  test('are printable ASCII whatever is accepted', () => {
    fc.assert(
      fc.property(fc.string({ unit: 'binary', maxLength: 100 }), (rest) => {
        let out: string;
        try {
          out = linkAddress(`https://${rest}`);
        } catch (error) {
          expect(error).toBeInstanceOf(RenderError);
          return;
        }
        for (const char of out) {
          expect(char > ' ' && char < '\u007f').toBe(true);
        }
      }),
      { seed: 33 },
    );
  });
});
