// Image sources of a print: data URLs decoded here, http(s) through the caller's `fetch` (spec, section 5).
// `asset:<name>` sources are read by the HTML reader itself and need nothing from here.

import { imageInfo, MOST_PIXELS } from '@pageloom/pdf';
import { PrintError, type PrintWarning } from './errors';
import type { ImageDecoder } from './options';

export interface ImageAsset {
  id: string;
  data: Uint8Array;
}

/** Sources of the print's images: what the HTML reader asks, and the images found for it. */
export interface ImageSources {
  /** The HTML reader's `images` option: the asset ID of a source, or undefined to leave it out. */
  lookup: (src: string) => string | undefined;
  /** Images found from data URLs and fetches, by asset ID. */
  images: ImageAsset[];
  /** Remote URLs the HTML asked for that have no bytes yet, in order. */
  remote: string[];
  /** Images in a format a decoder reads, not converted yet, by the key `decoded` takes them under. */
  undecoded: { key: string; data: Uint8Array; decoder: ImageDecoder }[];
}

/** The most bytes one remote or data-URL image may have. */
export const MOST_IMAGE_BYTES = 50_000_000;
/** The most remote images one print fetches. */
export const MOST_FETCHES = 500;

const PNG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
const JPEG = [0xff, 0xd8, 0xff];

/** Whether the bytes are a format the core embeds: PNG or JPEG. */
export const knownFormat = (data: Uint8Array) =>
  [PNG, JPEG].some((magic) => magic.every((byte, i) => data[i] === byte));

/** The bytes of a base64 data URL, or a reason it has none. */
export function dataUrl(src: string): Uint8Array | string {
  const comma = src.indexOf(',');
  if (comma < 0) return 'a data URL without a comma';
  const head = src.slice('data:'.length, comma).toLowerCase();
  const params = head.split(';').map((part) => part.trim());
  if (!params.includes('base64')) return 'a data URL that is not base64';
  // Whitespace is allowed inside base64 in HTML attributes; `atob` takes none.
  let payload = '';
  for (const char of src.slice(comma + 1)) {
    if (char !== ' ' && char !== '\n' && char !== '\r' && char !== '\t') payload += char;
  }
  if (payload.length > Math.ceil((MOST_IMAGE_BYTES * 4) / 3) + 4)
    return 'a data URL over the size limit';
  let binary: string;
  try {
    binary = globalThis.atob(payload);
  } catch {
    return 'a data URL with damaged base64';
  }
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

/** The absolute http(s) URL a source names, or undefined for any other source. */
export function remoteUrl(src: string, baseUrl: string | undefined): string | undefined {
  let url: URL;
  try {
    url = baseUrl === undefined ? new URL(src) : new URL(src, baseUrl);
  } catch {
    return undefined;
  }
  return url.protocol === 'http:' || url.protocol === 'https:' ? url.href : undefined;
}

/**
 * Decoded pixels one print may hold across all its images from the HTML (adr/0132): four images of the
 * largest size. Each image alone is still limited by `MOST_PIXELS`.
 */
export const MOST_PRINT_PIXELS = 4 * MOST_PIXELS;

/** A quick fingerprint of image bytes, so the same picture under another source is kept once. */
function fingerprint(data: Uint8Array): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < data.length; i++) {
    hash ^= data[i] as number;
    hash = Math.imul(hash, 0x01000193);
  }
  return `${data.length}:${(hash >>> 0).toString(16)}`;
}

const sameBytes = (a: Uint8Array, b: Uint8Array) =>
  a.length === b.length && a.every((byte, i) => byte === b[i]);

const short = (src: string) => (src.length > 80 ? `${src.slice(0, 77)}...` : src);

/**
 * Reads image sources for the HTML reader. Data URLs are decoded once each; remote URLs take the bytes
 * in `fetched` and are listed in `remote` otherwise. A source that gives no image warns, or fails the
 * print when `strict`.
 */
export function imageSources(options: {
  baseUrl?: string;
  fetched: ReadonlyMap<string, Uint8Array>;
  /** PNG files of images a decoder converted, by data URL or remote URL; null where it failed. */
  decoded?: ReadonlyMap<string, Uint8Array | null>;
  decoders?: readonly ImageDecoder[];
  /** Asset IDs the caller's own images already use. */
  taken: ReadonlySet<string>;
  strict: boolean;
  warnings: PrintWarning[];
}): ImageSources {
  const ids = new Map<string, string | undefined>();
  const images: ImageAsset[] = [];
  const remote: string[] = [];
  const undecoded: ImageSources['undecoded'] = [];
  const seen = new Map<string, { data: Uint8Array; id: string }[]>();
  let pixels = 0;
  let next = 0;
  const problem = (
    code: 'resource.image_missing' | 'resource.image_unsupported',
    message: string,
  ) => {
    if (options.strict) throw new PrintError(code, message);
    options.warnings.push({ code, message });
  };
  const add = (src: string, given: Uint8Array, prefix: string, key = src): string | undefined => {
    let data = given;
    if (!knownFormat(data)) {
      const converted = options.decoded?.get(key);
      // A failed conversion has already warned.
      if (converted === null) return undefined;
      if (converted !== undefined) data = converted;
    }
    if (!knownFormat(data)) {
      const decoder = options.decoders?.find((one) => one.matches(data));
      if (decoder) {
        if (!undecoded.some((one) => one.key === key)) undecoded.push({ key, data, decoder });
        return undefined;
      }
      problem(
        'resource.image_unsupported',
        `${short(src)} is not a PNG or JPEG image; it is left out.`,
      );
      return undefined;
    }
    const print = fingerprint(data);
    const same = seen.get(print)?.find((one) => sameBytes(one.data, data));
    if (same) return same.id;
    let size = 0;
    try {
      const { width, height } = imageInfo(data);
      size = width * height;
    } catch {
      // A broken or oversized image is reported where it is embedded, as before.
    }
    if (pixels + size > MOST_PRINT_PIXELS) {
      problem(
        'resource.image_unsupported',
        `${short(src)} would take the print's images over ${MOST_PRINT_PIXELS} pixels; it is left out.`,
      );
      return undefined;
    }
    pixels += size;
    let id: string;
    do {
      next += 1;
      id = `${prefix}-${next}`;
    } while (options.taken.has(id));
    images.push({ id, data });
    seen.set(print, [...(seen.get(print) ?? []), { data, id }]);
    return id;
  };
  const lookup = (src: string): string | undefined => {
    if (ids.has(src)) return ids.get(src);
    let id: string | undefined;
    if (src.slice(0, 5).toLowerCase() === 'data:') {
      const data = dataUrl(src);
      if (typeof data === 'string') {
        problem('resource.image_unsupported', `The image is ${data}; it is left out.`);
      } else {
        id = add(src, data, 'data');
      }
    } else {
      const url = remoteUrl(src, options.baseUrl);
      if (url !== undefined) {
        const data = options.fetched.get(url);
        if (ids.has(url)) id = ids.get(url);
        else if (data !== undefined) id = add(src, data, 'url', url);
        else if (!remote.includes(url)) remote.push(url);
        if (data !== undefined) ids.set(url, id);
      }
    }
    ids.set(src, id);
    return id;
  };
  return { lookup, images, remote, undecoded };
}

/** The largest PNG file a decoder may make, in bytes (adr/0108). */
export const MOST_DECODED_BYTES = MOST_IMAGE_BYTES * 4;

/**
 * Converts images with their decoders, in order, into PNG files. One that fails or makes a file that is
 * not PNG warns, or fails the print when `strict`, and is kept as null so it is left out.
 */
export async function decodeImages(
  pending: ImageSources['undecoded'],
  strict: boolean,
  warnings: PrintWarning[],
): Promise<Map<string, Uint8Array | null>> {
  const decoded = new Map<string, Uint8Array | null>();
  for (const { key, data, decoder } of pending) {
    if (decoded.has(key)) continue;
    const name = decoder.formats.join('/');
    let png: Uint8Array | undefined;
    try {
      png = await decoder.decode(data);
    } catch (error) {
      const why = error instanceof Error ? error.message : String(error);
      png = undefined;
      const message = `The ${name} image ${short(key)} cannot be read (${why}); it is left out.`;
      if (strict) throw new PrintError('resource.image_unsupported', message);
      warnings.push({ code: 'resource.image_unsupported', message });
      decoded.set(key, null);
      continue;
    }
    if (!(png instanceof Uint8Array) || !knownFormat(png) || png.length > MOST_DECODED_BYTES) {
      const message = `The ${name} decoder gave no usable PNG for ${short(key)}; it is left out.`;
      if (strict) throw new PrintError('resource.image_unsupported', message);
      warnings.push({ code: 'resource.image_unsupported', message });
      decoded.set(key, null);
      continue;
    }
    decoded.set(key, png);
  }
  return decoded;
}

/**
 * Fetches remote images through the caller's `fetch`, at most `MOST_FETCHES`, each in turn so the
 * order of requests is the same every time. A failed fetch warns, or fails the print when `strict`.
 */
export async function fetchImages(
  urls: readonly string[],
  fetch: ((url: string) => Promise<Uint8Array>) | undefined,
  strict: boolean,
  warnings: PrintWarning[],
): Promise<Map<string, Uint8Array>> {
  const fetched = new Map<string, Uint8Array>();
  const missing = (url: string, why: string) => {
    const message = `The image ${short(url)} ${why}; it is left out.`;
    if (strict) throw new PrintError('resource.image_missing', message);
    warnings.push({ code: 'resource.image_missing', message });
  };
  for (const [i, url] of urls.entries()) {
    if (fetch === undefined) {
      missing(url, 'needs resources.fetch to load');
      continue;
    }
    if (i >= MOST_FETCHES) {
      missing(url, `is past the limit of ${MOST_FETCHES} remote images`);
      continue;
    }
    try {
      const data = await fetch(url);
      if (!(data instanceof Uint8Array)) missing(url, 'was not fetched as bytes');
      else if (data.length > MOST_IMAGE_BYTES) missing(url, 'is over the size limit');
      else fetched.set(url, data);
    } catch (error) {
      if (error instanceof PrintError) throw error;
      missing(url, 'could not be fetched');
    }
  }
  return fetched;
}
