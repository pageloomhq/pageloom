import { PdfError } from '../error';
import { formatName, hexByte } from '../syntax';
import type { PdfRef, PdfValue } from './value';

function number(value: number): string {
  if (!Number.isFinite(value) || Math.abs(value) > 1e15) {
    throw new PdfError('a number is out of range');
  }
  if (Number.isInteger(value)) return String(value);
  let out = value.toFixed(10);
  while (out.endsWith('0')) out = out.slice(0, -1);
  if (out.endsWith('.')) out = out.slice(0, -1);
  return out === '-0' ? '0' : out;
}

/**
 * A parsed value as PDF syntax. `ref` writes each reference (default: as it is); strings are written
 * in hex. Streams are written by their owners, so one here is an error.
 */
export function serializeValue(
  value: PdfValue,
  ref: (r: PdfRef) => string = (r) => `${r.num} ${r.gen} R`,
  depth = 0,
): string {
  if (depth > 64) throw new PdfError('a value is nested too deeply');
  if (value === null) return 'null';
  if (typeof value === 'boolean') return String(value);
  if (typeof value === 'number') return number(value);
  if (Array.isArray(value)) {
    return `[${value.map((v) => serializeValue(v, ref, depth + 1)).join(' ')}]`;
  }
  switch (value.kind) {
    case 'name':
      return formatName(value.value);
    case 'string': {
      let hex = '';
      for (const byte of value.bytes) hex += hexByte(byte);
      return `<${hex}>`;
    }
    case 'ref':
      return ref(value);
    case 'dict': {
      let out = '<<';
      for (const [key, v] of value.map)
        out += ` ${formatName(key)} ${serializeValue(v, ref, depth + 1)}`;
      return `${out} >>`;
    }
    case 'stream':
      throw new PdfError('a stream stands where a value should');
  }
}
