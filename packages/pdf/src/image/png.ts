// A PNG as 8-bit samples, colour apart from transparency, which is how a PDF holds them. Every
// colour type, depth and interlacing is read; 16-bit samples keep their upper byte (adr/0046).
import { Unzlib } from 'fflate';
import { ImageError } from './error';
import { checkSize, imageInfo, long } from './info';

export interface Samples {
  width: number;
  height: number;
  channels: 1 | 3;
  /** `channels` bytes for each pixel, row by row. */
  color: Uint8Array;
  /** One byte for each pixel; absent where every pixel is opaque. */
  alpha?: Uint8Array;
}

const corrupt = (what: string) => new ImageError('corrupt', `a PNG ${what}`);

// Samples in a pixel, by colour type.
const SAMPLES = new Map([
  [0, 1],
  [2, 3],
  [3, 1],
  [4, 2],
  [6, 4],
]);
const DEPTHS = new Map([
  [0, [1, 2, 4, 8, 16]],
  [2, [8, 16]],
  [3, [1, 2, 4, 8]],
  [4, [8, 16]],
  [6, [8, 16]],
]);
// Where each pass of Adam7 starts and how far it steps: x, y, across, down.
const ADAM7 = [
  [0, 0, 8, 8],
  [4, 0, 8, 8],
  [0, 4, 4, 8],
  [2, 0, 4, 4],
  [0, 2, 2, 4],
  [1, 0, 2, 2],
  [0, 1, 1, 2],
] as const;
const WHOLE = [[0, 0, 1, 1]] as const;

interface Chunks {
  depth: number;
  type: number;
  interlaced: boolean;
  palette?: Uint8Array;
  transparency?: Uint8Array;
  data: Uint8Array[];
}

function chunksOf(file: Uint8Array): Chunks {
  const [depth, type, compression, filter, interlace] = file.subarray(24, 29);
  if (!DEPTHS.get(type as number)?.includes(depth as number)) {
    throw corrupt('has a colour type and depth that do not go together');
  }
  if (compression !== 0 || filter !== 0 || (interlace !== 0 && interlace !== 1)) {
    throw new ImageError('unsupported', 'a PNG of an unknown kind');
  }
  const found: Chunks = {
    depth: depth as number,
    type: type as number,
    interlaced: interlace === 1,
    data: [],
  };
  let at = 33;
  while (at + 12 <= file.length) {
    const length = long(file, at);
    const name = String.fromCharCode(...file.subarray(at + 4, at + 8));
    if (at + 12 + length > file.length) throw corrupt('is cut short');
    const body = file.subarray(at + 8, at + 8 + length);
    if (name === 'IEND') return found;
    if (name === 'PLTE') found.palette = body;
    if (name === 'tRNS') found.transparency = body;
    if (name === 'IDAT') found.data.push(body);
    at += 12 + length;
  }
  throw corrupt('is cut short');
}

/** Exactly `size` bytes out of the compressed parts, and no more than that is ever held. */
function inflate(parts: readonly Uint8Array[], size: number): Uint8Array {
  const out = new Uint8Array(size);
  let length = 0;
  const stream = new Unzlib((chunk) => {
    if (length + chunk.length > size) throw corrupt('holds more than its size says');
    out.set(chunk, length);
    length += chunk.length;
  });
  // In blocks of one size: a small block can unpack to very much, and pushing many tiny parts
  // one by one takes time that grows far faster than they do.
  const block = new Uint8Array(16_384);
  let held = 0;
  const push = (last: boolean) => {
    // A copy, as the stream may keep what it is given.
    stream.push(block.slice(0, held), last);
    held = 0;
  };
  try {
    for (const part of parts) {
      for (let at = 0; at < part.length; ) {
        const taken = Math.min(part.length - at, block.length - held);
        block.set(part.subarray(at, at + taken), held);
        held += taken;
        at += taken;
        if (held === block.length) push(false);
      }
    }
    push(true);
  } catch (error) {
    if (error instanceof ImageError) throw error;
    throw corrupt('cannot be unpacked');
  }
  if (length !== size) throw corrupt('holds less than its size says');
  return out;
}

const paeth = (left: number, up: number, corner: number) => {
  const guess = left + up - corner;
  const [a, b, c] = [Math.abs(guess - left), Math.abs(guess - up), Math.abs(guess - corner)];
  return a <= b && a <= c ? left : b <= c ? up : corner;
};

/** Undoes the filter of one row in place, given the row above already undone. */
function unfilter(row: Uint8Array, above: Uint8Array, filter: number, step: number): void {
  // A loop for each filter, as this runs for every byte of an image. A `Uint8Array` keeps the
  // lowest eight bits of what it is given.
  const { length } = row;
  if (filter === 0) return;
  if (filter === 1) {
    for (let i = step; i < length; i++) row[i] = (row[i] as number) + (row[i - step] as number);
  } else if (filter === 2) {
    for (let i = 0; i < length; i++) row[i] = (row[i] as number) + (above[i] as number);
  } else if (filter === 3) {
    for (let i = 0; i < length; i++) {
      const left = i >= step ? (row[i - step] as number) : 0;
      row[i] = (row[i] as number) + ((left + (above[i] as number)) >> 1);
    }
  } else if (filter === 4) {
    for (let i = 0; i < length; i++) {
      const left = i >= step ? (row[i - step] as number) : 0;
      const corner = i >= step ? (above[i - step] as number) : 0;
      row[i] = (row[i] as number) + paeth(left, above[i] as number, corner);
    }
  } else {
    throw corrupt('has a row filter that does not exist');
  }
}

export function decodePng(file: Uint8Array): Samples {
  const { width, height, channels: found } = imageInfo(file);
  // A PNG holds grey or colour; only a JPEG holds inks.
  const channels = found === 3 ? 3 : 1;
  checkSize(width, height);
  const { depth, type, interlaced, palette, transparency, data } = chunksOf(file);
  const samples = SAMPLES.get(type) as number;
  if (type === 3 && (!palette || palette.length % 3 !== 0 || palette.length > 768)) {
    throw corrupt('has no palette it can use');
  }
  const passes = (interlaced ? ADAM7 : WHOLE)
    .map(([x, y, across, down]) => ({
      x,
      y,
      across,
      down,
      columns: Math.ceil((width - x) / across),
      rows: Math.ceil((height - y) / down),
    }))
    .filter(({ columns, rows }) => columns > 0 && rows > 0);
  const rowBytes = (columns: number) => Math.ceil((columns * samples * depth) / 8);
  const size = passes.reduce((sum, pass) => sum + pass.rows * (1 + rowBytes(pass.columns)), 0);
  const raw = inflate(data, size);

  const color = new Uint8Array(width * height * channels);
  // A palette, a colour key or a channel of its own may make pixels see-through.
  const seeThrough = type === 4 || type === 6 || transparency !== undefined;
  const alpha = seeThrough ? new Uint8Array(width * height).fill(255) : undefined;
  const most = 2 ** depth - 1;
  const keyed = type === 0 || type === 2;
  const entries = type === 3 ? (palette as Uint8Array).length / 3 : 0;
  if (transparency && (keyed ? transparency.length !== channels * 2 : false)) {
    throw corrupt('names a see-through colour of the wrong size');
  }
  if (transparency && type === 3 && transparency.length > entries) {
    throw corrupt('has more transparency than colours');
  }
  // Only the bits the depth has count.
  const key =
    transparency && keyed
      ? Array.from(
          { length: channels },
          (_, i) =>
            (((transparency[i * 2] as number) << 8) | (transparency[i * 2 + 1] as number)) & most,
        )
      : undefined;
  const scaled = (value: number) =>
    depth === 16 ? value >> 8 : depth === 8 ? value : Math.round((value * 255) / most);
  const step = Math.max(1, (samples * depth) >> 3);
  const pixel = new Array<number>(samples);
  let at = 0;
  for (const pass of passes) {
    const length = rowBytes(pass.columns);
    let above: Uint8Array = new Uint8Array(length);
    for (let r = 0; r < pass.rows; r++) {
      const filter = raw[at] as number;
      const row = raw.subarray(at + 1, at + 1 + length);
      unfilter(row, above, filter, step);
      above = row;
      at += 1 + length;
      const y = pass.y + r * pass.down;
      // The usual rows are copied as they are: 8 bits, not interlaced, no palette or colour key.
      if (depth === 8 && !interlaced && type !== 3 && !key) {
        const from = y * width;
        if (samples === channels) {
          color.set(row, from * channels);
          continue;
        }
        const through = alpha as Uint8Array;
        for (let c = 0, i = 0; c < width; c++, i += samples) {
          for (let s = 0; s < channels; s++) {
            color[(from + c) * channels + s] = row[i + s] as number;
          }
          through[from + c] = row[i + channels] as number;
        }
        continue;
      }
      for (let c = 0; c < pass.columns; c++) {
        for (let s = 0; s < samples; s++) {
          const bit = (c * samples + s) * depth;
          pixel[s] =
            depth === 16
              ? ((row[bit >> 3] as number) << 8) | (row[(bit >> 3) + 1] as number)
              : depth === 8
                ? (row[bit >> 3] as number)
                : ((row[bit >> 3] as number) >> (8 - depth - (bit & 7))) & most;
        }
        const to = y * width + pass.x + c * pass.across;
        if (type === 3) {
          const index = pixel[0] as number;
          if (index * 3 >= (palette as Uint8Array).length) {
            throw corrupt('uses a colour its palette does not have');
          }
          color.set((palette as Uint8Array).subarray(index * 3, index * 3 + 3), to * 3);
          if (alpha) alpha[to] = transparency?.[index] ?? 255;
          continue;
        }
        for (let s = 0; s < channels; s++) color[to * channels + s] = scaled(pixel[s] as number);
        if (!alpha) continue;
        if (key) {
          if (key.every((value, s) => value === pixel[s])) alpha[to] = 0;
        } else if (type === 4 || type === 6) {
          alpha[to] = scaled(pixel[channels] as number);
        }
      }
    }
  }
  const opaque = alpha?.every((value) => value === 255);
  return { width, height, channels, color, ...(alpha && !opaque && { alpha }) };
}
