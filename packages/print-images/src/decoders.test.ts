import { describe, expect, test } from 'bun:test';
import { join } from 'node:path';
import { decodeBmp } from './bmp';
import { decodeGif } from './gif';
import { bmpDecoder, gifDecoder, imageDecoders } from './index';
import { encodePng, ImageDecodeError, type Pixels } from './png';

const dir = join(import.meta.dir, '../test-files');
const read = (name: string) => Bun.file(join(dir, name)).bytes();

/** Pixels compared with Pillow's, as RGBA bytes. */
async function same(name: string, decode: (bytes: Uint8Array) => Pixels) {
  const pixels = decode(await read(name));
  const expected = await read(`${name}.rgba`);
  expect(pixels.rgba.length).toBe(expected.length);
  let differ = 0;
  for (let i = 0; i < expected.length; i++) {
    // The colour under a fully transparent pixel does not show.
    const clear = expected[i - (i % 4) + 3] === 0 && i % 4 !== 3;
    if (!clear && pixels.rgba[i] !== expected[i]) differ++;
  }
  expect(differ).toBe(0);
  return pixels;
}

describe('BMP', () => {
  test.each(['rgb24.bmp', 'rgba32.bmp', 'pal8.bmp', 'mono1.bmp', 'alpha-v4.bmp'])(
    '%s reads as Pillow reads it',
    async (name) => {
      await same(name, decodeBmp);
    },
  );

  test('damaged and unread kinds are refused', async () => {
    const good = await read('rgb24.bmp');
    expect(() => decodeBmp(good.slice(0, 100))).toThrow(ImageDecodeError);
    const rle = good.slice();
    rle[30] = 1;
    expect(() => decodeBmp(rle)).toThrow('compressed');
    const huge = good.slice();
    new DataView(huge.buffer).setInt32(18, 40_000, true);
    expect(() => decodeBmp(huge)).toThrow('over the limit');
  });
});

describe('GIF', () => {
  test.each(['plain.gif', 'interlaced.gif', 'transparent.gif', 'large.gif'])(
    '%s: the first frame reads as Pillow reads it',
    async (name) => {
      await same(name, decodeGif);
    },
  );

  test('a cut file is refused', async () => {
    const good = await read('plain.gif');
    expect(() => decodeGif(good.slice(0, 40))).toThrow(ImageDecodeError);
  });
});

describe('decoders', () => {
  test('match their own files only, and give the same PNG every time', async () => {
    const bmp = await read('rgb24.bmp');
    const gif = await read('transparent.gif');
    expect([bmpDecoder.matches(bmp), bmpDecoder.matches(gif)]).toEqual([true, false]);
    expect([gifDecoder.matches(gif), gifDecoder.matches(bmp)]).toEqual([true, false]);
    const png = await gifDecoder.decode(gif);
    expect([...png.slice(0, 4)]).toEqual([0x89, 0x50, 0x4e, 0x47]);
    // Colour type 6: the transparent pixels keep their alpha.
    expect(png[25]).toBe(6);
    expect(await gifDecoder.decode(gif)).toEqual(png);
    expect((await bmpDecoder.decode(bmp))[25]).toBe(2);
    expect(imageDecoders().map((d) => d.formats[0])).toEqual(['bmp', 'gif', 'tiff']);
  });

  test('a PNG of the wrong size is refused', () => {
    expect(() => encodePng({ width: 2, height: 2, rgba: new Uint8Array(3) })).toThrow(
      ImageDecodeError,
    );
  });
});
