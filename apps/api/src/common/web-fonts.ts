// Web fonts to plain fonts (adr/0151): WOFF is unpacked here (zlib per table), WOFF2 with the
// approved WebAssembly decoder. The declared size is checked before anything is decoded, so a
// small file cannot unpack into a huge one.
import { inflateSync } from 'node:zlib';
import decompressWoff2 from 'woff2-encoder/decompress';

export class WebFontError extends Error {
  constructor(
    readonly code: 'font_invalid' | 'font_too_large',
    message: string,
  ) {
    super(message);
  }
}

const WOFF = 0x774f4646;
const WOFF2 = 0x774f4632;

/** `woff`, `woff2` or null for anything else. */
export function webFontFormat(bytes: Uint8Array): 'woff' | 'woff2' | null {
  if (bytes.length < 4) return null;
  const tag = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength).getUint32(0);
  return tag === WOFF ? 'woff' : tag === WOFF2 ? 'woff2' : null;
}

const invalid = () => new WebFontError('font_invalid', 'The web font could not be read.');

/** The TrueType or OpenType font inside a WOFF or WOFF2 file, at most `most` bytes. */
export async function unpackWebFont(bytes: Uint8Array, most: number): Promise<Uint8Array> {
  const format = webFontFormat(bytes);
  if (!format || bytes.length < 44) throw invalid();
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const total = view.getUint32(16);
  if (total > most) {
    throw new WebFontError('font_too_large', `The font unpacks to more than ${most} bytes.`);
  }
  if (format === 'woff2') {
    let out: Uint8Array;
    try {
      out = await decompressWoff2(bytes);
    } catch {
      throw invalid();
    }
    if (out.length > most) {
      throw new WebFontError('font_too_large', `The font unpacks to more than ${most} bytes.`);
    }
    return out;
  }
  return unpackWoff(view, bytes, most);
}

/** WOFF 1.0: a header, a table directory and each table zlib-compressed or stored. */
function unpackWoff(view: DataView, bytes: Uint8Array, most: number): Uint8Array {
  const flavor = view.getUint32(4);
  const numTables = view.getUint16(12);
  if (numTables === 0 || numTables > 1000 || 44 + numTables * 20 > bytes.length) throw invalid();
  const tables: { tag: number; offset: number; comp: number; orig: number; sum: number }[] = [];
  for (let i = 0; i < numTables; i++) {
    const at = 44 + i * 20;
    const table = {
      tag: view.getUint32(at),
      offset: view.getUint32(at + 4),
      comp: view.getUint32(at + 8),
      orig: view.getUint32(at + 12),
      sum: view.getUint32(at + 16),
    };
    if (table.offset + table.comp > bytes.length || table.comp > table.orig) throw invalid();
    tables.push(table);
  }
  const headerSize = 12 + numTables * 16;
  let size = headerSize;
  for (const t of tables) size += (t.orig + 3) & ~3;
  if (size > most) {
    throw new WebFontError('font_too_large', `The font unpacks to more than ${most} bytes.`);
  }
  const out = new Uint8Array(size);
  const o = new DataView(out.buffer);
  const power = 2 ** Math.floor(Math.log2(numTables));
  o.setUint32(0, flavor);
  o.setUint16(4, numTables);
  o.setUint16(6, power * 16);
  o.setUint16(8, Math.log2(power));
  o.setUint16(10, numTables * 16 - power * 16);
  let offset = headerSize;
  // The directory stays in the WOFF's order, which the format requires to be sorted by tag.
  for (const [i, t] of tables.entries()) {
    const raw = bytes.subarray(t.offset, t.offset + t.comp);
    let data: Uint8Array;
    try {
      data = t.comp < t.orig ? inflateSync(raw, { maxOutputLength: t.orig }) : raw;
    } catch {
      throw invalid();
    }
    if (data.length !== t.orig) throw invalid();
    const at = 12 + i * 16;
    o.setUint32(at, t.tag);
    o.setUint32(at + 4, t.sum);
    o.setUint32(at + 8, offset);
    o.setUint32(at + 12, t.orig);
    out.set(data, offset);
    offset += (t.orig + 3) & ~3;
  }
  return out;
}
