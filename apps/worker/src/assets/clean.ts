// The image cleaning pipeline (images design, section 4; adr/0142): every uploaded or imported image
// passes through it once. Type from the bytes; limits before pixels are made; EXIF orientation
// applied; metadata gone; JPEG kept JPEG, everything else made PNG, or JPEG at quality 92 when the
// source is lossy and opaque; a 256-pixel WebP thumbnail. Never logs bytes.
import encodeWebp from '@jsquash/webp/encode.js';
import { decodePng, ImageError, imageInfo } from '@pageloom/pdf';
import { encodePng, ImageDecodeError } from '@pageloom/print-images';
import { imageDecodersFromDisk } from '@pageloom/print-images/server';
import decodeJpeg from 'jpeg-js/lib/decoder.js';
import encodeJpeg from 'jpeg-js/lib/encoder.js';
import { orientation, stripJpeg } from './jpeg';
import { hasAlpha, orient, type Rgba, shrink } from './pixels';
import { type Sniffed, sniff } from './sniff';

/** The error codes of the images design, section 5.1: validation errors, never billed. */
export type AssetErrorCode =
  | 'image_not_found'
  | 'image_timeout'
  | 'image_too_large'
  | 'not_an_image'
  | 'image_blocked'
  | 'image_unsupported'
  | 'image_corrupt';

export class AssetError extends Error {
  override name = 'AssetError';
  constructor(
    readonly code: AssetErrorCode,
    message: string,
  ) {
    super(message);
  }
}

export interface CleanImage {
  /** What the file was. */
  source: Sniffed;
  format: 'jpeg' | 'png';
  mime: 'image/jpeg' | 'image/png';
  data: Uint8Array;
  width: number;
  height: number;
  hasAlpha: boolean;
  /** At most 256 pixels on its longer side, WebP. */
  thumbnail: Uint8Array;
}

export const JPEG_QUALITY = 92;
const THUMB = { width: 256, height: 256 };

/** Errors of the decoders, as the codes of section 5.1. */
function asAssetError(error: unknown): never {
  if (error instanceof AssetError) throw error;
  if (error instanceof ImageError) {
    throw new AssetError(
      error.kind === 'too_large'
        ? 'image_too_large'
        : error.kind === 'unsupported'
          ? 'image_unsupported'
          : 'image_corrupt',
      error.message,
    );
  }
  if (error instanceof ImageDecodeError && /over the limit/.test(error.message)) {
    throw new AssetError('image_too_large', error.message);
  }
  throw new AssetError('image_corrupt', 'the image file is damaged and could not be read');
}

/** A PNG's samples as RGBA. */
function pngPixels(bytes: Uint8Array): Rgba {
  const { width, height, channels, color, alpha } = decodePng(bytes);
  const data = new Uint8Array(width * height * 4);
  for (let i = 0; i < width * height; i++) {
    const o = i * 4;
    if (channels === 1) {
      const v = color[i] as number;
      data[o] = v;
      data[o + 1] = v;
      data[o + 2] = v;
    } else {
      data[o] = color[i * 3] as number;
      data[o + 1] = color[i * 3 + 1] as number;
      data[o + 2] = color[i * 3 + 2] as number;
    }
    data[o + 3] = alpha ? (alpha[i] as number) : 255;
  }
  return { width, height, data };
}

function jpegPixels(bytes: Uint8Array): Rgba {
  const {
    width,
    height,
    data: rgb,
  } = decodeJpeg(bytes, {
    useTArray: true,
    formatAsRGBA: false,
    maxResolutionInMP: 50,
    maxMemoryUsageInMB: 512,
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

/** WebP that is lossy (`VP8 `), and AVIF, which is almost always lossy. */
function lossy(kind: Sniffed, bytes: Uint8Array): boolean {
  if (kind === 'avif') return true;
  if (kind !== 'webp') return false;
  const text = new TextDecoder('latin1').decode(bytes.subarray(12, Math.min(bytes.length, 4096)));
  return text.includes('VP8 ') && !text.includes('VP8L');
}

async function thumbnail(image: Rgba): Promise<Uint8Array> {
  const small = shrink(image, THUMB);
  const data = new Uint8ClampedArray(small.data.buffer, small.data.byteOffset, small.data.length);
  const out = await encodeWebp(
    { data, width: small.width, height: small.height } as unknown as Parameters<
      typeof encodeWebp
    >[0],
    {
      quality: 75,
    },
  );
  return new Uint8Array(out);
}

const asJpeg = (image: Rgba) => new Uint8Array(encodeJpeg(image, JPEG_QUALITY).data);
const asPng = (image: Rgba) =>
  encodePng({ width: image.width, height: image.height, rgba: image.data });

/** Cleans one image file; throws an `AssetError` with a code of section 5.1. */
export async function cleanImage(bytes: Uint8Array): Promise<CleanImage> {
  const kind = sniff(bytes);
  if (kind === 'html' || kind === 'unknown') {
    throw new AssetError('not_an_image', 'this file is not an image');
  }
  if (kind === 'pdf') {
    throw new AssetError(
      'image_unsupported',
      'PDF files are not images; PDF backgrounds come later',
    );
  }
  if (kind === 'heic' || kind === 'svg') {
    throw new AssetError('image_unsupported', `${kind.toUpperCase()} images are not supported yet`);
  }
  try {
    if (kind === 'jpeg') {
      // The size from the header, before any pixels are made.
      const info = imageInfo(bytes);
      const turn = orientation(bytes);
      const pixels = orient(jpegPixels(bytes), turn);
      // CMYK becomes sRGB, and a turned photo is turned in its pixels: both are encoded again.
      const again = info.channels === 4 || turn !== 1;
      const data = again ? asJpeg(pixels) : stripJpeg(bytes);
      if (!data) throw new AssetError('image_corrupt', 'the JPEG file is damaged');
      return finish(kind, 'jpeg', data, pixels, false);
    }
    if (kind === 'png') {
      imageInfo(bytes);
      const pixels = pngPixels(bytes);
      const alpha = hasAlpha(pixels);
      return finish(kind, 'png', asPng(pixels), pixels, alpha);
    }
    const decoder = (await imageDecodersFromDisk()).find((d) => d.matches(bytes));
    if (!decoder) throw new AssetError('image_unsupported', 'this file type is not supported');
    const pixels = pngPixels(await decoder.decode(bytes));
    const alpha = hasAlpha(pixels);
    return lossy(kind, bytes) && !alpha
      ? finish(kind, 'jpeg', asJpeg(pixels), pixels, false)
      : finish(kind, 'png', asPng(pixels), pixels, alpha);
  } catch (error) {
    asAssetError(error);
  }
}

async function finish(
  source: Sniffed,
  format: 'jpeg' | 'png',
  data: Uint8Array,
  pixels: Rgba,
  alpha: boolean,
): Promise<CleanImage> {
  return {
    source,
    format,
    mime: format === 'jpeg' ? 'image/jpeg' : 'image/png',
    data,
    width: pixels.width,
    height: pixels.height,
    hasAlpha: alpha,
    thumbnail: await thumbnail(pixels),
  };
}
