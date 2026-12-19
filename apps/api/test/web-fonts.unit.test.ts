// Web fonts (adr/0151): WOFF and WOFF2 unpack to the font inside; sizes are checked first.
import { describe, expect, it } from 'bun:test';
import { fontFace } from '@pageloom/pdf';
import { compress } from 'woff2-encoder';
import { unpackWebFont, WebFontError, webFontFormat } from '../src/common/web-fonts';
import { toWoff } from './woff';

const ttf = new Uint8Array(
  await Bun.file(
    new URL('../../../assets/fonts/NotoSans-Regular.ttf', import.meta.url),
  ).arrayBuffer(),
);
const MB = 1024 * 1024;
// WOFF2 compression of a whole font takes seconds: made once for every test here.
const woff2 = await compress(ttf);

describe('web fonts', () => {
  it('unpacks WOFF and WOFF2 to a font that reads as the original', async () => {
    const family = fontFace(ttf)?.family;
    for (const packed of [toWoff(ttf), woff2]) {
      expect(webFontFormat(packed)).not.toBeNull();
      expect(packed.length).toBeLessThan(ttf.length);
      const font = await unpackWebFont(packed, 30 * MB);
      expect(fontFace(font)?.family).toBe(family);
    }
    expect(webFontFormat(ttf)).toBeNull();
  });

  it('refuses a file that claims too large a font before decoding it', async () => {
    for (const packed of [toWoff(ttf), woff2]) {
      const failure = await unpackWebFont(packed, 1000).catch((e: unknown) => e);
      expect(failure).toBeInstanceOf(WebFontError);
      expect((failure as WebFontError).code).toBe('font_too_large');
    }
  });

  it('refuses broken files', async () => {
    const woff = toWoff(ttf);
    const cut = woff.slice(0, woff.length / 2);
    const garbage = ttf.slice(0, 200);
    garbage.set([0x77, 0x4f, 0x46, 0x32]);
    for (const bad of [cut, garbage]) {
      const failure = await unpackWebFont(bad, 30 * MB).catch((e: unknown) => e);
      expect(failure).toBeInstanceOf(WebFontError);
    }
  });
});
