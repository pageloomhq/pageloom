// GIF: the first frame only, drawn on a transparent canvas of the logical screen's size.
import { checkSize, ImageDecodeError, type Pixels } from './png';

export const isGif = (bytes: Uint8Array) =>
  bytes.length > 13 &&
  bytes[0] === 0x47 &&
  bytes[1] === 0x49 &&
  bytes[2] === 0x46 &&
  bytes[3] === 0x38 &&
  (bytes[4] === 0x37 || bytes[4] === 0x39) &&
  bytes[5] === 0x61;

/** LZW codes to colour indexes, at most `count` of them. */
function lzw(data: Uint8Array, minSize: number, count: number): Uint8Array {
  if (minSize < 2 || minSize > 8) throw new ImageDecodeError('a bad LZW code size');
  const out = new Uint8Array(count);
  const clear = 1 << minSize;
  const end = clear + 1;
  const prefix = new Int16Array(4096);
  const suffix = new Uint8Array(4096);
  const first = new Uint8Array(4096);
  const stack = new Uint8Array(4097);
  for (let i = 0; i < clear; i++) {
    prefix[i] = -1;
    suffix[i] = i;
    first[i] = i;
  }
  let size = minSize + 1;
  let next = end + 1;
  let previous = -1;
  let written = 0;
  let bits = 0;
  let buffer = 0;
  for (let at = 0; at < data.length && written < count; ) {
    while (bits < size && at < data.length) {
      buffer |= (data[at++] as number) << bits;
      bits += 8;
    }
    if (bits < size) break;
    const code = buffer & ((1 << size) - 1);
    buffer >>>= size;
    bits -= size;
    if (code === clear) {
      size = minSize + 1;
      next = end + 1;
      previous = -1;
      continue;
    }
    if (code === end) break;
    let current = code;
    let depth = 0;
    if (code >= next) {
      if (code > next || previous < 0) throw new ImageDecodeError('a damaged LZW stream');
      stack[depth++] = first[previous] as number;
      current = previous;
    }
    while (current >= clear) {
      stack[depth++] = suffix[current] as number;
      current = prefix[current] as number;
    }
    stack[depth++] = current;
    while (depth > 0 && written < count) out[written++] = stack[--depth] as number;
    if (previous >= 0 && next < 4096) {
      prefix[next] = previous;
      // The new entry is the previous string and the first character of this one.
      suffix[next] = (code === next ? first[previous] : first[code]) as number;
      first[next] = first[previous] as number;
      next++;
      if (next === 1 << size && size < 12) size++;
    }
    previous = code;
  }
  return out;
}

export function decodeGif(bytes: Uint8Array): Pixels {
  if (!isGif(bytes)) throw new ImageDecodeError('not a GIF file');
  const need = (end: number) => {
    if (end > bytes.length) throw new ImageDecodeError('the file is cut short');
  };
  const u16 = (at: number) => (bytes[at] as number) | ((bytes[at + 1] as number) << 8);
  const width = u16(6);
  const height = u16(8);
  checkSize(width, height);
  const flags = bytes[10] as number;
  let at = 13;
  let global: Uint8Array | undefined;
  if (flags & 0x80) {
    const size = 3 * (1 << ((flags & 7) + 1));
    need(at + size);
    global = bytes.subarray(at, at + size);
    at += size;
  }
  let transparent = -1;
  for (;;) {
    need(at + 1);
    const kind = bytes[at] as number;
    if (kind === 0x3b) throw new ImageDecodeError('the file has no picture');
    if (kind === 0x21) {
      need(at + 2);
      const label = bytes[at + 1] as number;
      at += 2;
      if (label === 0xf9) {
        need(at + 6);
        if ((bytes[at + 1] as number) & 1) transparent = bytes[at + 4] as number;
      }
      // Sub-blocks to the end.
      for (;;) {
        need(at + 1);
        const length = bytes[at] as number;
        at += 1 + length;
        if (length === 0) break;
      }
      continue;
    }
    if (kind !== 0x2c) throw new ImageDecodeError('an unknown block');
    need(at + 10);
    const left = u16(at + 1);
    const top = u16(at + 3);
    const frameWidth = u16(at + 5);
    const frameHeight = u16(at + 7);
    const frameFlags = bytes[at + 9] as number;
    at += 10;
    checkSize(frameWidth, frameHeight);
    let palette = global;
    if (frameFlags & 0x80) {
      const size = 3 * (1 << ((frameFlags & 7) + 1));
      need(at + size);
      palette = bytes.subarray(at, at + size);
      at += size;
    }
    if (!palette) throw new ImageDecodeError('the picture has no colours');
    need(at + 1);
    const minSize = bytes[at] as number;
    at += 1;
    const parts: Uint8Array[] = [];
    let total = 0;
    for (;;) {
      need(at + 1);
      const length = bytes[at] as number;
      need(at + 1 + length);
      if (length === 0) {
        at += 1;
        break;
      }
      parts.push(bytes.subarray(at + 1, at + 1 + length));
      total += length;
      at += 1 + length;
    }
    const data = new Uint8Array(total);
    let offset = 0;
    for (const part of parts) {
      data.set(part, offset);
      offset += part.length;
    }
    const indexes = lzw(data, minSize, frameWidth * frameHeight);
    // Interlaced rows come in four passes.
    const rows: number[] = [];
    if (frameFlags & 0x40) {
      for (const [start, step] of [
        [0, 8],
        [4, 8],
        [2, 4],
        [1, 2],
      ] as const) {
        for (let y = start; y < frameHeight; y += step) rows.push(y);
      }
    } else for (let y = 0; y < frameHeight; y++) rows.push(y);
    const rgba = new Uint8Array(width * height * 4);
    for (const [i, frameY] of rows.entries()) {
      const y = top + frameY;
      if (y >= height) continue;
      for (let frameX = 0; frameX < frameWidth; frameX++) {
        const x = left + frameX;
        if (x >= width) continue;
        const index = indexes[i * frameWidth + frameX] as number;
        if (index === transparent) continue;
        const out = (y * width + x) * 4;
        rgba[out] = palette[index * 3] ?? 0;
        rgba[out + 1] = palette[index * 3 + 1] ?? 0;
        rgba[out + 2] = palette[index * 3 + 2] ?? 0;
        rgba[out + 3] = 255;
      }
    }
    return { width, height, rgba };
  }
}
