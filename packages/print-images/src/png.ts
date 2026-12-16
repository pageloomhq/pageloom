// RGBA pixels to a PNG file: 8 bits a channel, no filter, compressed with zlib. Same pixels, same bytes.
import { zlibSync } from 'fflate';

/** A picture as decoders make it: rows from the top, four bytes a pixel (red, green, blue, alpha). */
export interface Pixels {
  width: number;
  height: number;
  rgba: Uint8Array;
}

/** Sides and pixels a decoder accepts, before it makes any room for them. */
export const LONGEST_SIDE = 30_000;
export const MOST_PIXELS = 50_000_000;

export class ImageDecodeError extends Error {
  override name = 'ImageDecodeError';
}

/** Refuses a size that is empty or too large, before the pixels are made. */
export function checkSize(width: number, height: number): void {
  if (!Number.isInteger(width) || !Number.isInteger(height) || width < 1 || height < 1) {
    throw new ImageDecodeError('the picture has no size');
  }
  if (width > LONGEST_SIDE || height > LONGEST_SIDE || width * height > MOST_PIXELS) {
    throw new ImageDecodeError(`the picture is ${width} by ${height} pixels, over the limit`);
  }
}

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(bytes: Uint8Array): number {
  let c = 0xffffffff;
  for (const byte of bytes) c = (CRC_TABLE[(c ^ byte) & 0xff] as number) ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type: string, data: Uint8Array): Uint8Array {
  const out = new Uint8Array(12 + data.length);
  const view = new DataView(out.buffer);
  view.setUint32(0, data.length);
  for (let i = 0; i < 4; i++) out[4 + i] = type.charCodeAt(i);
  out.set(data, 8);
  view.setUint32(8 + data.length, crc32(out.subarray(4, 8 + data.length)));
  return out;
}

/** Whether every pixel is fully opaque, so the file can leave alpha out. */
function opaque(rgba: Uint8Array): boolean {
  for (let i = 3; i < rgba.length; i += 4) if (rgba[i] !== 255) return false;
  return true;
}

export function encodePng({ width, height, rgba }: Pixels): Uint8Array {
  checkSize(width, height);
  if (rgba.length !== width * height * 4)
    throw new ImageDecodeError('the pixels do not fill the picture');
  const alpha = !opaque(rgba);
  const channels = alpha ? 4 : 3;
  const stride = width * channels + 1;
  const raw = new Uint8Array(stride * height);
  for (let y = 0; y < height; y++) {
    // Filter 0: the row as it is.
    let at = y * stride + 1;
    for (let x = 0; x < width; x++) {
      const from = (y * width + x) * 4;
      raw[at++] = rgba[from] as number;
      raw[at++] = rgba[from + 1] as number;
      raw[at++] = rgba[from + 2] as number;
      if (alpha) raw[at++] = rgba[from + 3] as number;
    }
  }
  const header = new Uint8Array(13);
  const view = new DataView(header.buffer);
  view.setUint32(0, width);
  view.setUint32(4, height);
  header[8] = 8;
  header[9] = alpha ? 6 : 2;
  const parts = [
    new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', header),
    chunk('IDAT', zlibSync(raw, { level: 6 })),
    chunk('IEND', new Uint8Array()),
  ];
  const out = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0));
  let at = 0;
  for (const part of parts) {
    out.set(part, at);
    at += part.length;
  }
  return out;
}
