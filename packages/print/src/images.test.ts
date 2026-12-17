import { describe, expect, test } from 'bun:test';
import { join } from 'node:path';
import type { PrintWarning } from './errors';
import { dataUrl, fetchImages, imageSources, remoteUrl } from './images';

const corpus = join(import.meta.dir, '../../../tests/corpus/html/assets');
const png = await Bun.file(join(corpus, 'logo.png')).bytes();
const base64 = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes));

/** The header of a PNG of the given size: enough for the size checks, which read only the header. */
function pngOf(width: number, height: number): Uint8Array {
  const bytes = new Uint8Array(33);
  bytes.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52]);
  const view = new DataView(bytes.buffer);
  view.setUint32(16, width);
  view.setUint32(20, height);
  bytes.set([8, 2, 0, 0, 0], 24);
  return bytes;
}

describe('data URLs', () => {
  test('base64 decodes, whitespace and all', () => {
    const src = `data:image/png;base64,${base64(png).replace(/(.{60})/g, '$1\n ')}`;
    expect(dataUrl(src)).toEqual(png);
  });

  test('other data URLs give a reason', () => {
    expect(dataUrl('data:image/png,abc')).toBe('a data URL that is not base64');
    expect(dataUrl('data:image/png;base64')).toBe('a data URL without a comma');
    expect(dataUrl('data:image/png;base64,@@@')).toBe('a data URL with damaged base64');
  });
});

test('remote URLs: http(s) only, relative ones against the base', () => {
  expect(remoteUrl('https://example.com/a.png', undefined)).toBe('https://example.com/a.png');
  expect(remoteUrl('img/a.png', 'https://example.com/docs/')).toBe(
    'https://example.com/docs/img/a.png',
  );
  expect(remoteUrl('img/a.png', undefined)).toBeUndefined();
  expect(remoteUrl('file:///etc/passwd', undefined)).toBeUndefined();
  expect(remoteUrl('/etc/passwd', 'file:///home/')).toBeUndefined();
});

describe('image sources', () => {
  const sources = (fetched = new Map<string, Uint8Array>(), strict = false) => {
    const warnings: PrintWarning[] = [];
    const found = imageSources({ fetched, taken: new Set(['data-1']), strict, warnings });
    return { ...found, warnings };
  };

  test('each source is read once and named apart from the caller’s images', () => {
    const { lookup, images, warnings } = sources();
    const src = `data:image/png;base64,${base64(png)}`;
    expect(lookup(src)).toBe('data-2');
    expect(lookup(src)).toBe('data-2');
    expect(images).toHaveLength(1);
    expect(warnings).toEqual([]);
  });

  test('remote sources are listed until fetched', () => {
    const first = sources();
    expect(first.lookup('https://example.com/a.png')).toBeUndefined();
    expect(first.remote).toEqual(['https://example.com/a.png']);
    const second = sources(new Map([['https://example.com/a.png', png]]));
    expect(second.lookup('https://example.com/a.png')).toBe('url-1');
    expect(second.remote).toEqual([]);
  });

  test('bytes that are not PNG or JPEG warn, or fail when strict', () => {
    const src = `data:image/gif;base64,${btoa('GIF89a')}`;
    const { lookup, warnings } = sources();
    expect(lookup(src)).toBeUndefined();
    expect(warnings.map((w) => w.code)).toEqual(['resource.image_unsupported']);
    expect(() => sources(new Map(), true).lookup(src)).toThrow('not a PNG or JPEG');
  });
});

test('fetching: in order, failures warn, no fetch warns', async () => {
  const asked: string[] = [];
  const warnings: PrintWarning[] = [];
  const fetched = await fetchImages(
    ['https://a/1.png', 'https://a/2.png'],
    async (url) => {
      asked.push(url);
      if (url.endsWith('2.png')) throw new Error('404');
      return png;
    },
    false,
    warnings,
  );
  expect(asked).toEqual(['https://a/1.png', 'https://a/2.png']);
  expect([...fetched.keys()]).toEqual(['https://a/1.png']);
  expect(warnings.map((w) => w.message)).toEqual([
    'The image https://a/2.png could not be fetched; it is left out.',
  ]);
  const none: PrintWarning[] = [];
  await fetchImages(['https://a/1.png'], undefined, false, none);
  expect(none[0]?.message).toContain('needs resources.fetch');
  await expect(fetchImages(['https://a/1.png'], undefined, true, [])).rejects.toMatchObject({
    code: 'resource.image_missing',
  });
});

test('the same picture under another source is kept once, and the print has a pixel budget', () => {
  const warnings: PrintWarning[] = [];
  const sources = imageSources({ fetched: new Map(), taken: new Set(), strict: false, warnings });
  const png = pngOf(7000, 7000);
  const url = (data: Uint8Array, pad: string) => `data:image/png;base64,${pad}${base64(data)}`;
  const first = sources.lookup(url(png, ''));
  expect(first).toBeDefined();
  // Whitespace inside the base64 makes another source for the same bytes.
  expect(sources.lookup(url(png, ' '))).toBe(first);
  for (let i = 0; i < 3; i++)
    expect(sources.lookup(url(pngOf(7000, 7000 - i - 1), ''))).toBeDefined();
  expect(sources.lookup(url(pngOf(7000, 6000), ''))).toBeUndefined();
  expect(warnings.map((one) => one.code)).toEqual(['resource.image_unsupported']);
});
