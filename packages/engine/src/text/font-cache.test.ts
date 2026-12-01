import { describe, expect, test } from 'bun:test';
import { join } from 'node:path';
import { createFontCache } from './font-cache';

const assets = join(import.meta.dir, '../../../../assets/fonts');
const read = (name: string) => Bun.file(join(assets, `${name}-Regular.ttf`)).bytes();
const latin = await read('NotoSans');
const hebrew = await read('NotoSansHebrew');
const lao = await read('NotoSansLao');
const file = (id: string, data: Uint8Array) => ({ id, data });

describe('createFontCache', () => {
  test('parses a file once, whatever bytes object or ID it comes as', async () => {
    const cache = createFontCache({ limit: 10_000_000 });
    const first = await cache.font(file('a', latin));
    expect(await cache.font(file('a', latin))).toBe(first);
    expect((await cache.font(file('a', latin.slice()))).font).toBe(first.font);
    const renamed = await cache.font(file('b', latin));
    expect([renamed.id, renamed.font]).toEqual(['b', first.font]);
    expect(first.id).toBe('a');
    expect(cache.bytes).toBe(latin.length);
  });

  test('keeps files with one ID and different bytes apart', async () => {
    const cache = createFontCache({ limit: 10_000_000 });
    const first = await cache.font(file('a', latin));
    const other = await cache.font(file('a', hebrew));
    expect(other.font).not.toBe(first.font);
    expect(other.covers(0x5d0)).toBe(true);
    expect(cache.bytes).toBe(latin.length + hebrew.length);
  });

  test('drops the least recently used font to stay within its limit', async () => {
    const cache = createFontCache({ limit: latin.length + lao.length });
    const a = await cache.font(file('latin', latin));
    const b = await cache.font(file('hebrew', hebrew));
    // Using the first again leaves the second the oldest.
    await cache.font(file('latin', latin));
    await cache.font(file('lao', lao));
    expect(cache.bytes).toBe(latin.length + lao.length);
    expect((await cache.font(file('latin', latin))).font).toBe(a.font);
    expect((await cache.font(file('hebrew', hebrew))).font).not.toBe(b.font);
    expect(cache.bytes).toBeLessThanOrEqual(latin.length + lao.length);
  });

  test('does not make room for a font that cannot fit', async () => {
    const cache = createFontCache({ limit: hebrew.length });
    const kept = await cache.font(file('hebrew', hebrew));
    const large = await cache.font(file('latin', latin));
    expect(large.covers(0x41)).toBe(true);
    expect(cache.bytes).toBe(hebrew.length);
    expect((await cache.font(file('hebrew', hebrew))).font).toBe(kept.font);
    expect((await cache.font(file('latin', latin))).font).not.toBe(large.font);
  });

  test('trusts the hash a provider gives, for files of one length', async () => {
    const cache = createFontCache({ limit: 10_000_000 });
    const sha256 = 'a'.repeat(64);
    const first = await cache.font({ ...file('a', latin), sha256 });
    const patched = latin.slice().fill(0, latin.length - 4);
    expect((await cache.font({ ...file('b', patched), sha256 })).font).toBe(first.font);
    // Another length is another file, whatever the hash says.
    expect((await cache.font({ ...file('c', hebrew), sha256 })).font).not.toBe(first.font);
  });

  test('works out a hash that is not one', async () => {
    const cache = createFontCache({ limit: 10_000_000 });
    const patched = latin.slice().fill(0, latin.length - 4);
    for (const sha256 of ['', 'same', 'A'.repeat(64)]) {
      const first = await cache.font({ ...file('a', latin), sha256 });
      const other = await cache.font({ ...file('b', patched), sha256 });
      expect(other.font).not.toBe(first.font);
    }
  });

  test('takes bytes shared between threads', async () => {
    const shared = new Uint8Array(new SharedArrayBuffer(hebrew.length));
    shared.set(hebrew);
    const cache = createFontCache({ limit: 10_000_000 });
    const first = await cache.font(file('a', shared));
    expect((await cache.font(file('a', hebrew))).font).toBe(first.font);
  });

  test('works out the hash of a bytes object only once', async () => {
    const cache = createFontCache({ limit: 10_000_000 });
    const data = latin.slice();
    const first = await cache.font(file('a', data));
    // Bytes must not change after they are handed over: this is not noticed.
    data.fill(0, data.length - 4);
    expect((await cache.font(file('a', data))).font).toBe(first.font);
  });

  test('keeps nothing that is not a font, and refuses a bad limit', async () => {
    const cache = createFontCache({ limit: 1000 });
    await expect(cache.font(file('bad', new Uint8Array(100)))).rejects.toThrow('not a font');
    expect(cache.bytes).toBe(0);
    for (const limit of [-1, Number.NaN]) {
      expect(() => createFontCache({ limit })).toThrow(RangeError);
    }
  });

  test('parses a file once when asked for it twice at a time', async () => {
    const cache = createFontCache({ limit: 10_000_000 });
    const [a, b] = await Promise.all([1, 2].map(() => cache.font(file('a', latin))));
    expect(a?.font).toBe(b?.font as NonNullable<typeof b>['font']);
  });
});
