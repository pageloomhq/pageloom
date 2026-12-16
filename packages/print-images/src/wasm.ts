// WebP and AVIF through Squoosh's WebAssembly decoders (@jsquash), and TIFF through utif2 (adr/0108). The
// WebAssembly files are given by the host, as compiled modules or bytes: this file reads nothing itself.
import avifDecode, { init as initAvif } from '@jsquash/avif/decode.js';
import webpDecode, { init as initWebp } from '@jsquash/webp/decode.js';
import * as UTIF from 'utif2';
import { bmpDecoder, gifDecoder } from './classic';
import type { ImageDecoder } from './decoder';
import { checkSize, encodePng, ImageDecodeError } from './png';

export type WasmSource = Uint8Array | WebAssembly.Module;

const ascii = (bytes: Uint8Array, at: number, text: string) =>
  [...text].every((char, i) => bytes[at + i] === char.charCodeAt(0));

const isWebp = (bytes: Uint8Array) =>
  bytes.length > 30 && ascii(bytes, 0, 'RIFF') && ascii(bytes, 8, 'WEBP');

/** The size a WebP file says it has, read before any pixels are made. */
function webpSize(bytes: Uint8Array): { width: number; height: number } {
  const u24 = (at: number) =>
    (bytes[at] as number) | ((bytes[at + 1] as number) << 8) | ((bytes[at + 2] as number) << 16);
  if (ascii(bytes, 12, 'VP8X')) return { width: u24(24) + 1, height: u24(27) + 1 };
  if (ascii(bytes, 12, 'VP8L')) {
    const bits =
      (bytes[21] as number) |
      ((bytes[22] as number) << 8) |
      ((bytes[23] as number) << 16) |
      ((bytes[24] as number) << 24);
    return { width: (bits & 0x3fff) + 1, height: ((bits >>> 14) & 0x3fff) + 1 };
  }
  if (ascii(bytes, 12, 'VP8 ')) {
    const u16 = (at: number) => ((bytes[at] as number) | ((bytes[at + 1] as number) << 8)) & 0x3fff;
    return { width: u16(26), height: u16(28) };
  }
  throw new ImageDecodeError('an unknown kind of WebP');
}

/** An ISO media file of the AVIF brand: `ftyp` with `avif` or `avis`. */
const isAvif = (bytes: Uint8Array) =>
  bytes.length > 16 &&
  ascii(bytes, 4, 'ftyp') &&
  (ascii(bytes, 8, 'avif') || ascii(bytes, 8, 'avis'));

/** The size in the first `ispe` box of an AVIF file, if one is found in its first 64 KB. */
function avifSize(bytes: Uint8Array): { width: number; height: number } | undefined {
  const end = Math.min(bytes.length - 16, 65_536);
  for (let at = 0; at < end; at++) {
    if (!ascii(bytes, at, 'ispe')) continue;
    const view = new DataView(bytes.buffer, bytes.byteOffset + at + 8, 8);
    return { width: view.getUint32(0), height: view.getUint32(4) };
  }
  return undefined;
}

const isTiff = (bytes: Uint8Array) =>
  bytes.length > 8 &&
  ((bytes[0] === 0x49 && bytes[1] === 0x49 && bytes[2] === 42 && bytes[3] === 0) ||
    (bytes[0] === 0x4d && bytes[1] === 0x4d && bytes[2] === 0 && bytes[3] === 42));

const compiled = async (source: WasmSource) =>
  source instanceof WebAssembly.Module
    ? source
    : WebAssembly.compile(source as Uint8Array<ArrayBuffer>);

const buffer = (bytes: Uint8Array) =>
  bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;

/** Each codec is set up once, with the first module given for it. */
let webpReady: Promise<void> | undefined;
let avifReady: Promise<void> | undefined;

/** WebP, lossy and lossless, with alpha; an animation shows its first frame. */
export function webpDecoder(wasm: WasmSource): ImageDecoder {
  return {
    formats: ['webp'],
    matches: isWebp,
    async decode(bytes) {
      const { width, height } = webpSize(bytes);
      checkSize(width, height);
      webpReady ??= compiled(wasm).then((module) => initWebp(module));
      await webpReady;
      const image = await webpDecode(buffer(bytes));
      return encodePng({
        width: image.width,
        height: image.height,
        rgba: new Uint8Array(image.data.buffer),
      });
    },
  };
}

/** AVIF, 8 bits a channel; an image sequence shows its first frame. */
export function avifDecoder(wasm: WasmSource): ImageDecoder {
  return {
    formats: ['avif'],
    matches: isAvif,
    async decode(bytes) {
      const size = avifSize(bytes);
      if (!size) throw new ImageDecodeError('the AVIF file gives no size');
      checkSize(size.width, size.height);
      avifReady ??= compiled(wasm).then((module) => initAvif(module));
      await avifReady;
      const image = await avifDecode(buffer(bytes));
      if (!image) throw new ImageDecodeError('the AVIF file cannot be read');
      return encodePng({
        width: image.width,
        height: image.height,
        rgba: new Uint8Array(image.data.buffer),
      });
    },
  };
}

/** TIFF, the first page, in the kinds utif2 reads (uncompressed, LZW, Deflate, PackBits, JPEG, CCITT). */
export const tiffDecoder: ImageDecoder = {
  formats: ['tiff'],
  matches: isTiff,
  decode(bytes) {
    const data = buffer(bytes);
    let ifds: UTIF.IFD[];
    try {
      ifds = UTIF.decode(data);
    } catch {
      throw new ImageDecodeError('the TIFF file is damaged');
    }
    const first = ifds[0];
    if (!first) throw new ImageDecodeError('the TIFF file has no page');
    const width = Number((first.t256 as number[] | undefined)?.[0]);
    const height = Number((first.t257 as number[] | undefined)?.[0]);
    checkSize(width, height);
    try {
      UTIF.decodeImage(data, first);
    } catch {
      throw new ImageDecodeError('the TIFF picture cannot be read');
    }
    const rgba = UTIF.toRGBA8(first);
    return encodePng({ width, height, rgba });
  },
};

/** The WebAssembly files of the decoders, as the host loads them. */
export interface DecoderWasm {
  webp?: WasmSource;
  avif?: WasmSource;
}

/** Every decoder: BMP, GIF and TIFF always; WebP and AVIF when their WebAssembly is given. */
export function imageDecoders(wasm: DecoderWasm = {}): ImageDecoder[] {
  return [
    bmpDecoder,
    gifDecoder,
    tiffDecoder,
    ...(wasm.webp ? [webpDecoder(wasm.webp)] : []),
    ...(wasm.avif ? [avifDecoder(wasm.avif)] : []),
  ];
}
