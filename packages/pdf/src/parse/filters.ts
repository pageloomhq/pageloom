import { Unzlib } from 'fflate';
import { damaged, PdfParseError } from './error';
import type { Budget } from './limits';
import { dictOf, isName, type PdfDict, type PdfStream, type PdfValue } from './value';

type Resolve = (value: PdfValue | undefined) => PdfValue;

const ALIASES: Record<string, string> = {
  Fl: 'FlateDecode',
  AHx: 'ASCIIHexDecode',
  A85: 'ASCII85Decode',
  RL: 'RunLengthDecode',
};
const SLICE = 4096;

/** Bytes that are collected up to a limit, which is checked before the room is made. */
class Sink {
  private bytes = new Uint8Array(1024);
  length = 0;
  constructor(private readonly limit: number) {}

  private room(more: number): void {
    const need = this.length + more;
    if (need > this.limit)
      throw new PdfParseError('pdf.limit', 'a stream decodes to too much data');
    if (need <= this.bytes.length) return;
    const grown = new Uint8Array(Math.min(this.limit, Math.max(need, this.bytes.length * 2)));
    grown.set(this.bytes.subarray(0, this.length));
    this.bytes = grown;
  }

  push(byte: number): void {
    this.room(1);
    this.bytes[this.length++] = byte;
  }

  fill(byte: number, count: number): void {
    this.room(count);
    this.bytes.fill(byte, this.length, this.length + count);
    this.length += count;
  }

  result(): Uint8Array {
    return this.bytes.slice(0, this.length);
  }
}

/** The decoded data of a stream whose filters are all structural; image filters are refused. */
export function decodeStream(stream: PdfStream, resolve: Resolve, budget: Budget): Uint8Array {
  const filter = resolve(stream.dict.map.get('Filter') ?? stream.dict.map.get('F'));
  const parms = resolve(stream.dict.map.get('DecodeParms') ?? stream.dict.map.get('DP'));
  const filters = (Array.isArray(filter) ? filter : filter === null ? [] : [filter]).map(resolve);
  if (filters.length > 8) throw new PdfParseError('pdf.limit', 'a stream has too many filters');
  const parmList = Array.isArray(parms) ? parms : [parms];
  let data = stream.raw;
  filters.forEach((f, i) => {
    if (!isName(f)) throw damaged('a stream filter is not a name');
    const name = ALIASES[f.value] ?? f.value;
    const p = dictOf(resolve(parmList[i] ?? null));
    const read = (key: string, fallback: number): number => {
      const v = resolve(p?.map.get(key));
      return typeof v === 'number' && Number.isInteger(v) && v >= 0 ? v : fallback;
    };
    const limit = Math.min(
      budget.limits.maxStreamBytes,
      Math.max(data.length * budget.limits.maxExpansion, 1 << 20),
    );
    if (name === 'FlateDecode') {
      data = predict(inflate(data, limit), p, read, limit);
    } else if (name === 'ASCIIHexDecode') data = asciiHex(data);
    else if (name === 'ASCII85Decode') data = ascii85(data, limit);
    else if (name === 'RunLengthDecode') data = runLength(data, limit);
    else throw new PdfParseError('pdf.unsupported', `the stream filter ${name} is not supported`);
    budget.decode(data.length);
  });
  return data;
}

function inflate(data: Uint8Array, limit: number): Uint8Array {
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    const z = new Unzlib((chunk) => {
      total += chunk.length;
      if (total > limit) throw new PdfParseError('pdf.limit', 'a stream decodes to too much data');
      chunks.push(chunk);
    });
    // Small slices, as fflate decodes all it is given before it hands anything over.
    for (let at = 0; at < data.length || at === 0; at += SLICE) {
      z.push(data.subarray(at, at + SLICE), at + SLICE >= data.length);
    }
  } catch (error) {
    if (error instanceof PdfParseError) throw error;
    // fflate's errors say only that the data is not valid, so they are not kept as a cause.
    void error;
    throw damaged('a compressed stream is damaged');
  }
  const out = new Uint8Array(total);
  let at = 0;
  for (const chunk of chunks) {
    out.set(chunk, at);
    at += chunk.length;
  }
  return out;
}

function predict(
  data: Uint8Array,
  parms: PdfDict | undefined,
  read: (key: string, fallback: number) => number,
  limit: number,
): Uint8Array {
  const predictor = read('Predictor', 1);
  if (!parms || predictor === 1) return data;
  const colors = read('Colors', 1);
  const bits = read('BitsPerComponent', 8);
  const columns = read('Columns', 1);
  const row = Math.ceil((colors * bits * columns) / 8);
  const pixel = Math.max(1, Math.ceil((colors * bits) / 8));
  if (colors < 1 || colors > 32 || columns < 1 || ![1, 2, 4, 8, 16].includes(bits) || row > limit) {
    throw damaged('the predictor parameters of a stream are not valid');
  }
  if (predictor === 2) {
    if (bits !== 8)
      throw new PdfParseError('pdf.unsupported', 'a TIFF predictor needs 8-bit samples');
    const out = Uint8Array.from(data);
    for (let at = 0; at < out.length; at += row) {
      for (let i = at + pixel; i < Math.min(at + row, out.length); i++) {
        out[i] = ((out[i] as number) + (out[i - pixel] as number)) & 255;
      }
    }
    return out;
  }
  if (predictor < 10 || predictor > 15) {
    throw new PdfParseError('pdf.unsupported', `the predictor ${predictor} is not supported`);
  }
  const rows = Math.ceil(data.length / (row + 1));
  if (rows * row > limit) throw new PdfParseError('pdf.limit', 'a stream decodes to too much data');
  const out = new Uint8Array(rows * row);
  for (let r = 0; r < rows; r++) {
    const from = r * (row + 1);
    const tag = data[from] as number;
    const to = r * row;
    for (let i = 0; i < row; i++) {
      const x = data[from + 1 + i] ?? 0;
      const a = i >= pixel ? (out[to + i - pixel] as number) : 0;
      const b = r > 0 ? (out[to - row + i] as number) : 0;
      const c = r > 0 && i >= pixel ? (out[to - row + i - pixel] as number) : 0;
      let add: number;
      if (tag === 0) add = 0;
      else if (tag === 1) add = a;
      else if (tag === 2) add = b;
      else if (tag === 3) add = (a + b) >> 1;
      else if (tag === 4) {
        const p = a + b - c;
        const pa = Math.abs(p - a);
        const pb = Math.abs(p - b);
        const pc = Math.abs(p - c);
        add = pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
      } else throw damaged('a PNG row has an unknown filter');
      out[to + i] = (x + add) & 255;
    }
  }
  return out;
}

function asciiHex(data: Uint8Array): Uint8Array {
  const out: number[] = [];
  let high = -1;
  for (const c of data) {
    if (c === 62) break;
    const v =
      c >= 48 && c <= 57 ? c - 48 : c >= 65 && c <= 70 ? c - 55 : c >= 97 && c <= 102 ? c - 87 : -1;
    if (v < 0) continue;
    if (high < 0) high = v;
    else {
      out.push(high * 16 + v);
      high = -1;
    }
  }
  if (high >= 0) out.push(high * 16);
  return Uint8Array.from(out);
}

function ascii85(data: Uint8Array, limit: number): Uint8Array {
  const out = new Sink(limit);
  let group: number[] = [];
  const flush = (count: number): void => {
    let n = 0;
    for (let i = 0; i < 5; i++) n = n * 85 + (group[i] ?? 84);
    for (let i = 0; i < count - 1; i++) out.push((n / 2 ** (24 - 8 * i)) & 255);
    group = [];
  };
  for (let i = 0; i < data.length; i++) {
    const c = data[i] as number;
    if (c === 126) break;
    if (c <= 32) continue;
    if (c === 122 && group.length === 0) out.fill(0, 4);
    else if (c >= 33 && c <= 117) {
      group.push(c - 33);
      if (group.length === 5) flush(5);
    } else throw damaged('an ASCII85 stream holds another character');
  }
  if (group.length === 1) throw damaged('an ASCII85 stream ends early');
  if (group.length > 1) flush(group.length);
  return out.result();
}

function runLength(data: Uint8Array, limit: number): Uint8Array {
  const out = new Sink(limit);
  for (let i = 0; i < data.length; ) {
    const n = data[i++] as number;
    if (n === 128) break;
    if (n < 128) {
      for (let k = 0; k <= n && i < data.length; k++) out.push(data[i++] as number);
    } else {
      out.fill(data[i++] ?? 0, 257 - n);
    }
  }
  return out.result();
}
