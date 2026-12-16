import { PdfError } from '../error';

/** A DER element: its tag, and where its content and the whole element lie in `bytes`. */
export interface Tlv {
  readonly tag: number;
  readonly bytes: Uint8Array;
  /** The first byte of the element. */
  readonly start: number;
  /** The first byte of the content. */
  readonly body: number;
  /** One past the last byte of the element. */
  readonly end: number;
}

export const TAG = {
  integer: 0x02,
  bitString: 0x03,
  octetString: 0x04,
  null: 0x05,
  oid: 0x06,
  sequence: 0x30,
  set: 0x31,
} as const;

const bad = (what: string): PdfError => new PdfError(`the ${what} is not valid DER`);

/** Reads one element at `at`; `what` names the input in errors. */
export function readTlv(bytes: Uint8Array, at: number, what: string, limit = bytes.length): Tlv {
  if (at + 2 > limit) throw bad(what);
  const tag = bytes[at] as number;
  // Tags above 30 take more bytes; nothing we read uses them.
  if ((tag & 0x1f) === 0x1f) throw bad(what);
  let length = bytes[at + 1] as number;
  let body = at + 2;
  if (length & 0x80) {
    const count = length & 0x7f;
    if (count === 0 || count > 4 || body + count > limit) throw bad(what);
    length = 0;
    for (let i = 0; i < count; i++) length = length * 256 + (bytes[body + i] as number);
    body += count;
  }
  const end = body + length;
  if (end > limit) throw bad(what);
  return { tag, bytes, start: at, body, end };
}

/** The elements inside a constructed element. */
export function children(tlv: Tlv, what: string): Tlv[] {
  const out: Tlv[] = [];
  for (let at = tlv.body; at < tlv.end; ) {
    const child = readTlv(tlv.bytes, at, what, tlv.end);
    out.push(child);
    at = child.end;
  }
  return out;
}

/** The whole element, tag and length included. */
export const whole = (tlv: Tlv): Uint8Array => tlv.bytes.subarray(tlv.start, tlv.end);
export const content = (tlv: Tlv): Uint8Array => tlv.bytes.subarray(tlv.body, tlv.end);

export function concat(parts: readonly Uint8Array[]): Uint8Array {
  let size = 0;
  for (const part of parts) size += part.length;
  const out = new Uint8Array(size);
  let at = 0;
  for (const part of parts) {
    out.set(part, at);
    at += part.length;
  }
  return out;
}

export function tlv(tag: number, ...parts: Uint8Array[]): Uint8Array {
  const body = concat(parts);
  const n = body.length;
  let head: number[];
  if (n < 0x80) head = [tag, n];
  else if (n < 0x100) head = [tag, 0x81, n];
  else if (n < 0x10000) head = [tag, 0x82, n >> 8, n & 255];
  else head = [tag, 0x83, n >> 16, (n >> 8) & 255, n & 255];
  return concat([Uint8Array.from(head), body]);
}

export const sequence = (...parts: Uint8Array[]): Uint8Array => tlv(TAG.sequence, ...parts);

/** A DER SET OF: its elements sorted by their encodings. */
export function setOf(...parts: Uint8Array[]): Uint8Array {
  const sorted = [...parts].sort(compareBytes);
  return tlv(TAG.set, ...sorted);
}

function compareBytes(a: Uint8Array, b: Uint8Array): number {
  const n = Math.min(a.length, b.length);
  for (let i = 0; i < n; i++) {
    const d = (a[i] as number) - (b[i] as number);
    if (d !== 0) return d;
  }
  return a.length - b.length;
}

export const octetString = (bytes: Uint8Array): Uint8Array => tlv(TAG.octetString, bytes);
export const derNull = (): Uint8Array => Uint8Array.of(TAG.null, 0);

/** A context-specific tag: `[n]`, constructed unless `primitive`. */
export const context = (n: number, primitive = false): number => (primitive ? 0x80 : 0xa0) | n;

export function smallInteger(value: number): Uint8Array {
  if (value < 0 || value > 127) throw new PdfError('a small DER integer is out of range');
  return Uint8Array.of(TAG.integer, 1, value);
}

/** An unsigned big-endian number as a DER INTEGER. */
export function unsignedInteger(bytes: Uint8Array): Uint8Array {
  let from = 0;
  while (from < bytes.length - 1 && bytes[from] === 0) from++;
  const trimmed = bytes.subarray(from);
  const pad = ((trimmed[0] ?? 0) & 0x80) !== 0;
  return tlv(TAG.integer, pad ? Uint8Array.of(0) : new Uint8Array(0), trimmed);
}

export function oid(dotted: string): Uint8Array {
  const arcs = dotted.split('.').map(Number);
  const first = arcs[0] as number;
  const second = arcs[1] as number;
  const out: number[] = [first * 40 + second];
  for (const arc of arcs.slice(2)) {
    const groups: number[] = [arc & 0x7f];
    for (let rest = Math.floor(arc / 128); rest > 0; rest = Math.floor(rest / 128)) {
      groups.unshift((rest & 0x7f) | 0x80);
    }
    out.push(...groups);
  }
  return tlv(TAG.oid, Uint8Array.from(out));
}

/** The dotted form of an OBJECT IDENTIFIER element. */
export function readOid(element: Tlv, what: string): string {
  if (element.tag !== TAG.oid || element.end === element.body) throw bad(what);
  const arcs: number[] = [];
  let value = 0;
  for (let i = element.body; i < element.end; i++) {
    const byte = element.bytes[i] as number;
    value = value * 128 + (byte & 0x7f);
    if (value > Number.MAX_SAFE_INTEGER / 128) throw bad(what);
    if ((byte & 0x80) === 0) {
      if (arcs.length === 0) {
        const top = Math.min(2, Math.floor(value / 40));
        arcs.push(top, value - top * 40);
      } else arcs.push(value);
      value = 0;
    }
  }
  return arcs.join('.');
}

const PEM_BEGIN = '-----BEGIN ';
const PEM_END = '-----END ';

/**
 * The DER blocks of `input`: the PEM blocks it holds in order, with their labels, or the input itself
 * when it is not PEM.
 */
export function pemBlocks(input: Uint8Array): { label: string; der: Uint8Array }[] {
  if (input[0] === TAG.sequence) return [{ label: '', der: input }];
  const text = new TextDecoder('latin1').decode(input);
  const blocks: { label: string; der: Uint8Array }[] = [];
  let at = text.indexOf(PEM_BEGIN);
  while (at >= 0) {
    const labelEnd = text.indexOf('-----', at + PEM_BEGIN.length);
    if (labelEnd < 0) break;
    const label = text.slice(at + PEM_BEGIN.length, labelEnd);
    const end = text.indexOf(`${PEM_END}${label}-----`, labelEnd);
    if (end < 0) throw new PdfError(`the PEM block ${label} has no end line`);
    blocks.push({ label, der: base64(text.slice(labelEnd + 5, end)) });
    at = text.indexOf(PEM_BEGIN, end + PEM_END.length);
  }
  return blocks;
}

const BASE64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

function base64(text: string): Uint8Array {
  const out: number[] = [];
  let buffer = 0;
  let bits = 0;
  for (const char of text) {
    if (char === '=' || char === '\n' || char === '\r' || char === ' ' || char === '\t') continue;
    const value = BASE64.indexOf(char);
    if (value < 0) throw new PdfError('a PEM block holds a character that is not base64');
    buffer = (buffer << 6) | value;
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      out.push((buffer >> bits) & 255);
    }
  }
  return Uint8Array.from(out);
}
