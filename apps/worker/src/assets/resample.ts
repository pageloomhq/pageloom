// A smaller copy of a normalized image for `maxDpi` (images design, section 6): never larger, the
// same format, re-encoded once. Cached by checksum and target size.
import { decodePng, imageInfo } from '@pageloom/pdf';
import { encodePng } from '@pageloom/print-images';
import decodeJpeg from 'jpeg-js/lib/decoder.js';
import encodeJpeg from 'jpeg-js/lib/encoder.js';
import { JPEG_QUALITY } from './clean';
import { type Rgba, shrink } from './pixels';

function pixelsOf(bytes: Uint8Array, format: 'jpeg' | 'png'): Rgba {
  if (format === 'jpeg') {
    const {
      width,
      height,
      data: rgb,
    } = decodeJpeg(bytes, {
      useTArray: true,
      formatAsRGBA: false,
      maxResolutionInMP: 50,
    });
    const data = new Uint8Array(width * height * 4);
    for (let i = 0, o = 0; i < rgb.length; i += 3, o += 4) {
      data[o] = rgb[i] as number;
      data[o + 1] = rgb[i + 1] as number;
      data[o + 2] = rgb[i + 2] as number;
      data[o + 3] = 255;
    }
    return { width, height, data };
  }
  const { width, height, channels, color, alpha } = decodePng(bytes);
  const data = new Uint8Array(width * height * 4);
  for (let i = 0; i < width * height; i++) {
    const c = channels === 1 ? [color[i], color[i], color[i]] : color.subarray(i * 3, i * 3 + 3);
    data.set(c as ArrayLike<number>, i * 4);
    data[i * 4 + 3] = alpha ? (alpha[i] as number) : 255;
  }
  return { width, height, data };
}

const cache = new Map<string, Uint8Array>();
const MOST_CACHED = 64;

/**
 * The image at most `maxWidth` pixels wide (in proportion), or the same bytes when it already is.
 * `checksum` names the file for the variant cache.
 */
export function resampleTo(bytes: Uint8Array, maxWidth: number, checksum?: string): Uint8Array {
  const info = imageInfo(bytes);
  const width = Math.max(1, Math.floor(maxWidth));
  if (info.width <= width) return bytes;
  const key = checksum ? `${checksum}:${width}` : undefined;
  const hit = key ? cache.get(key) : undefined;
  if (hit) return hit;
  const pixels = pixelsOf(bytes, info.format);
  const small = shrink(pixels, { width, height: Number.MAX_SAFE_INTEGER });
  const out =
    info.format === 'jpeg'
      ? new Uint8Array(encodeJpeg(small, JPEG_QUALITY).data)
      : encodePng({ width: small.width, height: small.height, rgba: small.data });
  if (key) {
    if (cache.size >= MOST_CACHED) cache.delete(cache.keys().next().value as string);
    cache.set(key, out);
  }
  return out;
}
