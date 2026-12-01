import { PdfError } from './error';

const LIMIT = 2_147_483_647;

/** A PDF number: fixed precision of four decimals, never an exponent or "-0". */
export function formatNumber(value: number): string {
  if (!Number.isFinite(value) || Math.abs(value) > LIMIT) {
    throw new PdfError(`number out of range: ${value}`);
  }
  const text = value.toFixed(4).replace(/\.?0+$/, '');
  return text === '-0' ? '0' : text;
}

export function hexByte(value: number): string {
  return value.toString(16).toUpperCase().padStart(2, '0');
}

export function hex16(value: number): string {
  return value.toString(16).toUpperCase().padStart(4, '0');
}

export function formatName(name: string): string {
  let out = '/';
  for (const byte of new TextEncoder().encode(name)) {
    const char = String.fromCharCode(byte);
    const regular = byte > 0x20 && byte < 0x7f && !'#()<>[]{}/%'.includes(char);
    out += regular ? char : `#${hexByte(byte)}`;
  }
  return out;
}

/** UTF-16BE in hex, as ToUnicode maps need it. */
export function utf16Hex(text: string): string {
  let out = '';
  for (const char of text) {
    const code = char.codePointAt(0) as number;
    if (code >= 0xd800 && code <= 0xdfff) throw new PdfError('text contains a lone surrogate');
    for (let i = 0; i < char.length; i++) out += hex16(char.charCodeAt(i));
  }
  return out;
}
