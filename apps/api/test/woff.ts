// Test files in WOFF 1.0, made from a TrueType font.
import { deflateSync } from 'node:zlib';

/** A WOFF 1.0 file of `font`, every table compressed. */
export function toWoff(font: Uint8Array): Uint8Array {
  const view = new DataView(font.buffer, font.byteOffset, font.byteLength);
  const n = view.getUint16(4);
  const tables = Array.from({ length: n }, (_, i) => {
    const at = 12 + i * 16;
    const offset = view.getUint32(at + 8);
    const length = view.getUint32(at + 12);
    const raw = font.subarray(offset, offset + length);
    const packed = deflateSync(raw);
    return {
      tag: view.getUint32(at),
      sum: view.getUint32(at + 4),
      orig: length,
      data: packed.length < length ? new Uint8Array(packed) : raw,
    };
  });
  let size = 44 + n * 20;
  for (const t of tables) size += (t.data.length + 3) & ~3;
  const out = new Uint8Array(size);
  const o = new DataView(out.buffer);
  o.setUint32(0, 0x774f4646);
  o.setUint32(4, view.getUint32(0));
  o.setUint32(8, size);
  o.setUint16(12, n);
  o.setUint32(16, font.length);
  let at = 44 + n * 20;
  for (const [i, t] of tables.entries()) {
    const d = 44 + i * 20;
    o.setUint32(d, t.tag);
    o.setUint32(d + 4, at);
    o.setUint32(d + 8, t.data.length);
    o.setUint32(d + 12, t.orig);
    o.setUint32(d + 16, t.sum);
    out.set(t.data, at);
    at += (t.data.length + 3) & ~3;
  }
  return out;
}
