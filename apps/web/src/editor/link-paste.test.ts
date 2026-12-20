import { describe, expect, test } from 'bun:test';
import { looksLikePicture, pastedLink } from './link-paste';

describe('pasting a link', () => {
  test("a picture's link asks how to paste it; a web page's link is linked text", () => {
    expect(pastedLink('https://cdn.example.com/p/123.JPG', [])).toEqual({
      kind: 'picture',
      url: 'https://cdn.example.com/p/123.JPG',
    });
    expect(pastedLink(' https://example.com/about \n', [])).toEqual({
      kind: 'page',
      url: 'https://example.com/about',
    });
    expect(pastedLink('http://example.com/a.png?size=2', [])?.kind).toBe('picture');
  });

  test('the one picture of pasted HTML counts, whatever its name', () => {
    expect(pastedLink('', ['https://example.com/image?id=4'])).toEqual({
      kind: 'picture',
      url: 'https://example.com/image?id=4',
    });
    expect(
      pastedLink('https://example.com/image?id=4', ['https://example.com/image?id=4'])?.kind,
    ).toBe('picture');
    // Two pictures, or a data: picture, are left to the HTML paste.
    expect(pastedLink('', ['https://a.example/1.png', 'https://a.example/2.png'])).toBeNull();
    expect(pastedLink('', ['data:image/png;base64,AAAA'])).toBeNull();
  });

  test('text that is not just a link is not a link paste', () => {
    expect(pastedLink('see https://example.com/a.png', [])).toBeNull();
    expect(pastedLink('ftp://example.com/a.png', [])).toBeNull();
    expect(pastedLink('javascript:alert(1)', [])).toBeNull();
    expect(pastedLink('', [])).toBeNull();
  });

  test('picture endings are read from the path only', () => {
    expect(looksLikePicture(new URL('https://e.com/a.webp'))).toBe(true);
    expect(looksLikePicture(new URL('https://e.com/a?f=b.png'))).toBe(false);
  });
});
