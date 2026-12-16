// BMP and GIF, read by our own code.
import { decodeBmp, isBmp } from './bmp';
import type { ImageDecoder } from './decoder';
import { decodeGif, isGif } from './gif';
import { encodePng, type Pixels } from './png';

const toPng = (decode: (bytes: Uint8Array) => Pixels) => (bytes: Uint8Array) =>
  encodePng(decode(bytes));

/** Windows bitmaps, uncompressed. */
export const bmpDecoder: ImageDecoder = {
  formats: ['bmp'],
  matches: isBmp,
  decode: toPng(decodeBmp),
};

/** GIF, the first frame. */
export const gifDecoder: ImageDecoder = {
  formats: ['gif'],
  matches: isGif,
  decode: toPng(decodeGif),
};
