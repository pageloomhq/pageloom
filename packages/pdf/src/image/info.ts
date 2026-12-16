// What an image is, read from its first bytes and never from a name or a declared type. Nothing
// here decodes pixels, so that a limit stops an image before it takes memory (adr/0046).
import { ImageError } from './error';

export interface ImageInfo {
  format: 'jpeg' | 'png';
  /** In pixels. */
  width: number;
  height: number;
  /** 1 for greyscale, 3 for colour and 4 for a CMYK JPEG, not counting transparency. */
  channels: 1 | 3 | 4;
  /** A CMYK JPEG from Adobe's software, which stores its inks inverted. */
  inverted?: boolean;
}

// The limits of the image design, section 4.1.
export const MOST_PIXELS = 50_000_000;
export const LONGEST_SIDE = 16_384;

const PNG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

export const isPng = (data: Uint8Array) => PNG.every((byte, i) => data[i] === byte);
const isJpeg = (data: Uint8Array) => data[0] === 0xff && data[1] === 0xd8 && data[2] === 0xff;

export function checkSize(width: number, height: number): void {
  if (!(width > 0 && height > 0)) throw new ImageError('corrupt', 'an image has no size');
  if (width > LONGEST_SIDE || height > LONGEST_SIDE || width * height > MOST_PIXELS) {
    throw new ImageError('too_large', `an image of ${width} by ${height} pixels is too large`);
  }
}

const word = (data: Uint8Array, at: number) => ((data[at] ?? 0) << 8) | (data[at + 1] ?? 0);

export const long = (data: Uint8Array, at: number) => word(data, at) * 0x10000 + word(data, at + 2);

/** The frame header of a JPEG that a PDF can hold as it is. */
function jpegInfo(data: Uint8Array): ImageInfo {
  const corrupt = () => new ImageError('corrupt', 'a JPEG is damaged');
  let at = 2;
  let found: ImageInfo | undefined;
  // The quantisation tables defined, and those the components of the frame name.
  const tables = new Set<number>();
  let named: number[] = [];
  let adobe = false;
  while (at + 1 < data.length) {
    if (data[at] !== 0xff) throw corrupt();
    const marker = data[at + 1] as number;
    // Fill bytes, and markers that carry nothing.
    if (marker === 0xff) {
      at += 1;
      continue;
    }
    // A second start, or an end before the picture.
    if (marker === 0xd8 || marker === 0xd9) throw corrupt();
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
      at += 2;
      continue;
    }
    const length = word(data, at + 2);
    if (length < 2 || at + 2 + length > data.length) throw corrupt();
    // Adobe's segment, which marks inverted inks in a CMYK JPEG.
    if (marker === 0xee && length >= 7) {
      adobe = String.fromCharCode(...data.subarray(at + 4, at + 9)) === 'Adobe';
    }
    // Quantisation tables: one or several, each of 64 values of one or two bytes.
    if (marker === 0xdb) {
      let table = at + 4;
      while (table < at + 2 + length) {
        const [precision, id] = [(data[table] as number) >> 4, (data[table] as number) & 15];
        if (precision > 1 || id > 3) throw corrupt();
        tables.add(id);
        table += 1 + 64 * (precision + 1);
      }
      if (table !== at + 2 + length) throw corrupt();
    }
    // Start of frame: baseline, extended and progressive are what a reader of PDF decodes.
    if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) {
      if (marker > 0xc2) throw new ImageError('unsupported', 'a JPEG of an unusual kind');
      const channels = data[at + 9];
      if (data[at + 4] !== 8) throw new ImageError('unsupported', 'a JPEG of more than 8 bits');
      if (channels !== 1 && channels !== 3 && channels !== 4) {
        throw new ImageError('unsupported', 'a JPEG with other colour channels');
      }
      if (found || length !== 8 + 3 * channels) throw corrupt();
      named = Array.from({ length: channels }, (_, i) => {
        // Each component says how often it is sampled across and down, and which table it uses.
        const sampling = data[at + 11 + 3 * i] as number;
        const [across, down] = [sampling >> 4, sampling & 15];
        if (across < 1 || across > 4 || down < 1 || down > 4) throw corrupt();
        return data[at + 12 + 3 * i] as number;
      });
      const [height, width] = [word(data, at + 5), word(data, at + 7)];
      checkSize(width, height);
      found = { format: 'jpeg', width, height, channels };
    }
    // Start of scan: the picture itself follows, which must end where a JPEG ends.
    if (marker === 0xda) {
      let end = data.length - 2;
      while (end > at && !(data[end] === 0xff && data[end + 1] === 0xd9)) end -= 1;
      if (!found || end <= at || !named.every((table) => tables.has(table))) throw corrupt();
      return found.channels === 4 && adobe ? { ...found, inverted: true } : found;
    }
    at += 2 + length;
  }
  throw corrupt();
}

function pngInfo(data: Uint8Array): ImageInfo {
  const header = String.fromCharCode(...data.subarray(12, 16));
  if (data.length < 33 || long(data, 8) !== 13 || header !== 'IHDR') {
    throw new ImageError('corrupt', 'a PNG does not start with its header');
  }
  const [width, height] = [long(data, 16), long(data, 20)];
  checkSize(width, height);
  const type = data[25] as number;
  return { format: 'png', width, height, channels: type === 0 || type === 4 ? 1 : 3 };
}

export function imageInfo(data: Uint8Array): ImageInfo {
  if (isPng(data)) return pngInfo(data);
  if (isJpeg(data)) return jpegInfo(data);
  throw new ImageError('unsupported', 'an image is neither a PNG nor a JPEG');
}
