import { describe, expect, test } from 'bun:test';
import { join } from 'node:path';
import { unzlibSync } from 'fflate';
import { imageDecodersFromDisk } from './server';

const dir = join(import.meta.dir, '../test-files');
const read = (name: string) => Bun.file(join(dir, name)).bytes();
const decoders = await imageDecodersFromDisk();
const byFormat = (format: string) => {
  const found = decoders.find((one) => one.formats.includes(format));
  if (!found) throw new Error(format);
  return found;
};

/** The pixels of a PNG made by `encodePng`: filter 0, RGB or RGBA. */
function pixelsOf(png: Uint8Array): Uint8Array {
  const view = new DataView(png.buffer, png.byteOffset);
  const width = view.getUint32(16);
  const height = view.getUint32(20);
  const channels = png[25] === 6 ? 4 : 3;
  // IDAT is the chunk after IHDR, whose type starts at byte 37.
  const idat = 37;
  const length = view.getUint32(idat - 4);
  const raw = unzlibSync(png.subarray(idat + 4, idat + 4 + length));
  const out = new Uint8Array(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const from = y * (width * channels + 1) + 1 + x * channels;
      const to = (y * width + x) * 4;
      out[to] = raw[from] as number;
      out[to + 1] = raw[from + 1] as number;
      out[to + 2] = raw[from + 2] as number;
      out[to + 3] = channels === 4 ? (raw[from + 3] as number) : 255;
    }
  }
  return out;
}

/** The largest and the mean difference of a channel from Pillow's pixels. */
async function compare(name: string, format: string): Promise<{ most: number; mean: number }> {
  const decoder = byFormat(format);
  const bytes = await read(name);
  expect(decoder.matches(bytes)).toBe(true);
  const got = pixelsOf(await decoder.decode(bytes));
  const expected = await read(`${name}.rgba`);
  expect(got.length).toBe(expected.length);
  let most = 0;
  let sum = 0;
  for (let i = 0; i < got.length; i++) {
    const difference = Math.abs((got[i] as number) - (expected[i] as number));
    most = Math.max(most, difference);
    sum += difference;
  }
  return { most, mean: sum / got.length };
}
const worst = async (name: string, format: string) => (await compare(name, format)).most;

describe('WebAssembly and TIFF decoders', () => {
  test('lossless WebP and TIFF give exactly Pillow’s pixels', async () => {
    expect(await worst('lossless.webp', 'webp')).toBe(0);
    expect(await worst('lzw.tif', 'tiff')).toBe(0);
    expect(await worst('deflate.tif', 'tiff')).toBe(0);
  });

  test('lossy WebP and AVIF are close to Pillow’s', async () => {
    // Encoders and decoders of lossy formats differ in rounding and in how they upsample colour.
    for (const [name, format] of [
      ['lossy.webp', 'webp'],
      ['plain.avif', 'avif'],
    ] as const) {
      const { most, mean } = await compare(name, format);
      expect(mean).toBeLessThan(1);
      expect(most).toBeLessThanOrEqual(32);
    }
  });

  test('each decoder matches only its own files; the same file gives the same PNG', async () => {
    const files = await Promise.all(
      ['lossy.webp', 'plain.avif', 'lzw.tif', 'plain.gif', 'rgb24.bmp'].map(read),
    );
    const table = decoders.map((one) => files.map((file) => one.matches(file)));
    expect(table).toEqual([
      [false, false, false, false, true],
      [false, false, false, true, false],
      [false, false, true, false, false],
      [true, false, false, false, false],
      [false, true, false, false, false],
    ]);
    const webp = byFormat('webp');
    expect(await webp.decode(files[0] as Uint8Array)).toEqual(
      await webp.decode(files[0] as Uint8Array),
    );
  });

  test('damaged files and huge sizes are refused before decoding', async () => {
    const webp = await read('lossy.webp');
    const huge = webp.slice();
    // VP8 frame size fields.
    huge[26] = 0xff;
    huge[27] = 0x3f;
    huge[28] = 0xff;
    huge[29] = 0x3f;
    await expect(Promise.resolve().then(() => byFormat('webp').decode(huge))).rejects.toThrow(
      'over the limit',
    );
    const tiff = await read('lzw.tif');
    await expect(
      Promise.resolve().then(() => byFormat('tiff').decode(tiff.slice(0, 12))),
    ).rejects.toThrow();
    const avif = await read('plain.avif');
    await expect(
      Promise.resolve().then(() => byFormat('avif').decode(avif.slice(0, 40))),
    ).rejects.toThrow();
  });
});
