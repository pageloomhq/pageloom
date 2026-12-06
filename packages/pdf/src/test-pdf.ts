// Minimal reader for the files this writer produces; not a general PDF parser.
import { unzlibSync } from 'fflate';

export interface PdfObject {
  dict: string;
  /** Decoded stream data, for stream objects. */
  stream?: Uint8Array;
}

/** One character per byte, so string offsets are byte offsets. */
export function latin1(bytes: Uint8Array): string {
  let out = '';
  for (let i = 0; i < bytes.length; i += 8192) {
    out += String.fromCharCode(...bytes.subarray(i, i + 8192));
  }
  return out;
}

export function concat(chunks: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(chunks.reduce((sum, c) => sum + c.length, 0));
  let at = 0;
  for (const chunk of chunks) {
    out.set(chunk, at);
    at += chunk.length;
  }
  return out;
}

/** Follows startxref and the xref table; throws when an offset or a stream length is wrong. */
export function readPdf(bytes: Uint8Array): { objects: Map<number, PdfObject>; trailer: string } {
  const text = latin1(bytes);
  const start = /startxref\n(\d+)\n%%EOF\n$/.exec(text);
  if (!start) throw new Error('no startxref at the end');
  const xrefAt = Number(start[1]);
  const head = /^xref\n0 (\d+)\n/.exec(text.slice(xrefAt));
  if (!head) throw new Error('startxref does not point at the xref table');
  const count = Number(head[1]);
  const table = xrefAt + head[0].length;
  if (text.slice(table, table + 20) !== '0000000000 65535 f \n') throw new Error('bad free entry');

  const objects = new Map<number, PdfObject>();
  for (let n = 1; n < count; n++) {
    const entry = /^(\d{10}) 00000 n \n$/.exec(text.slice(table + n * 20, table + n * 20 + 20));
    if (!entry) throw new Error(`bad xref entry ${n}`);
    const at = Number(entry[1]);
    const open = `${n} 0 obj\n`;
    if (!text.startsWith(open, at)) throw new Error(`offset of object ${n} is wrong`);
    const body = at + open.length;
    const end = text.indexOf('\nendobj\n', body);
    const streamAt = text.indexOf('\nstream\n', body);
    if (streamAt === -1 || streamAt > end) {
      objects.set(n, { dict: text.slice(body, end) });
      continue;
    }
    const dict = text.slice(body, streamAt);
    const length = Number(/\/Length (\d+)/.exec(dict)?.[1]);
    const data = streamAt + '\nstream\n'.length;
    if (!text.startsWith('\nendstream\nendobj\n', data + length)) {
      throw new Error(`stream length of object ${n} is wrong`);
    }
    // A JPEG, and a stream with no filter, stay as they were written.
    const held = bytes.subarray(data, data + length);
    const plain = dict.includes('/DCTDecode') || !dict.includes('/Filter');
    objects.set(n, { dict, stream: plain ? held : unzlibSync(held) });
  }
  return { objects, trailer: text.slice(table + count * 20, start.index) };
}
