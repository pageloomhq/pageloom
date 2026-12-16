// Windows bitmaps: uncompressed 1, 4, 8, 16, 24 and 32 bits a pixel, with BI_RGB or BI_BITFIELDS, rows
// from the bottom or the top. RLE and embedded JPEG or PNG are refused.
import { checkSize, ImageDecodeError, type Pixels } from './png';

const BI_RGB = 0;
const BI_BITFIELDS = 3;
const BI_ALPHABITFIELDS = 6;

export const isBmp = (bytes: Uint8Array) =>
  bytes.length > 26 && bytes[0] === 0x42 && bytes[1] === 0x4d;

/** A mask's shift and the largest value under it. */
function field(mask: number): { shift: number; max: number } {
  if (mask === 0) return { shift: 0, max: 0 };
  let shift = 0;
  while (((mask >>> shift) & 1) === 0) shift++;
  return { shift, max: mask >>> shift };
}

export function decodeBmp(bytes: Uint8Array): Pixels {
  if (!isBmp(bytes)) throw new ImageDecodeError('not a BMP file');
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const need = (end: number) => {
    if (end > bytes.length) throw new ImageDecodeError('the file is cut short');
  };
  const offset = view.getUint32(10, true);
  const headerSize = view.getUint32(14, true);
  if (headerSize < 40) throw new ImageDecodeError('the BMP header is of an old kind');
  need(14 + headerSize);
  const width = view.getInt32(18, true);
  const rawHeight = view.getInt32(22, true);
  const bits = view.getUint16(28, true);
  const compression = view.getUint32(30, true);
  const topDown = rawHeight < 0;
  const height = Math.abs(rawHeight);
  checkSize(width, height);
  if (compression !== BI_RGB && compression !== BI_BITFIELDS && compression !== BI_ALPHABITFIELDS) {
    throw new ImageDecodeError('compressed BMP files are not read');
  }
  if (![1, 4, 8, 16, 24, 32].includes(bits)) throw new ImageDecodeError(`${bits} bits a pixel`);

  // Masks: in the header (V3 and later) or just after a 40-byte one.
  let masks: number[];
  if (compression === BI_RGB) {
    masks =
      bits === 16 ? [0x7c00, 0x03e0, 0x001f, 0] : [0xff0000, 0xff00, 0xff, bits === 32 ? 0 : 0];
  } else {
    need(14 + 40 + 16);
    masks = [0, 1, 2, 3].map((i) =>
      i === 3 && headerSize < 56 && compression !== BI_ALPHABITFIELDS
        ? 0
        : view.getUint32(54 + i * 4, true),
    );
  }
  const fields = masks.map(field);

  let palette: number[][] = [];
  if (bits <= 8) {
    const colours = view.getUint32(46, true) || 1 << bits;
    const start = 14 + headerSize;
    need(start + colours * 4);
    palette = Array.from({ length: colours }, (_, i) => [
      bytes[start + i * 4 + 2] as number,
      bytes[start + i * 4 + 1] as number,
      bytes[start + i * 4] as number,
    ]);
  }

  const stride = Math.ceil((width * bits) / 32) * 4;
  need(offset + stride * height);
  const rgba = new Uint8Array(width * height * 4);
  let anyAlpha = false;
  for (let row = 0; row < height; row++) {
    const y = topDown ? row : height - 1 - row;
    const start = offset + row * stride;
    for (let x = 0; x < width; x++) {
      const out = (y * width + x) * 4;
      if (bits <= 8) {
        const bit = x * bits;
        const byte = bytes[start + (bit >> 3)] as number;
        const index = (byte >> (8 - bits - (bit & 7))) & ((1 << bits) - 1);
        const colour = palette[index] ?? [0, 0, 0];
        rgba.set([colour[0] as number, colour[1] as number, colour[2] as number, 255], out);
        continue;
      }
      if (bits === 24) {
        const at = start + x * 3;
        rgba.set([bytes[at + 2] as number, bytes[at + 1] as number, bytes[at] as number, 255], out);
        continue;
      }
      const value =
        bits === 16 ? view.getUint16(start + x * 2, true) : view.getUint32(start + x * 4, true);
      for (let c = 0; c < 4; c++) {
        const { shift, max } = fields[c] as { shift: number; max: number };
        if (max === 0) {
          rgba[out + c] = 255;
          continue;
        }
        rgba[out + c] = Math.round((((value >>> shift) & max) * 255) / max);
      }
      if (fields[3]?.max) anyAlpha ||= rgba[out + 3] !== 0;
    }
  }
  // A 32-bit file whose alpha mask is set but holds only zeros means no alpha at all.
  if (fields[3]?.max && !anyAlpha) for (let i = 3; i < rgba.length; i += 4) rgba[i] = 255;
  return { width, height, rgba };
}
