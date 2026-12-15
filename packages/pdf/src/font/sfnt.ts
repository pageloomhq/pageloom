import { PdfError } from '../error';
import { type Embedding, embeddingPermission } from './permission';

/** What the PDF font objects need from a TrueType font. Lengths are in font units. */
export interface FontInfo {
  postScriptName: string;
  unitsPerEm: number;
  glyphCount: number;
  bbox: [number, number, number, number];
  ascent: number;
  descent: number;
  capHeight: number;
  italicAngle: number;
  fixedPitch: boolean;
  embedding: Embedding;
  advanceWidth(glyphId: number): number;
  /** Bytes of outline data; 0 for blank or removed glyphs. */
  glyphLength(glyphId: number): number;
}

const TRUETYPE = [0x00010000, 0x74727565]; // 1.0 and 'true'

export function parseFont(data: Uint8Array): FontInfo {
  try {
    return read(data);
  } catch (error) {
    // DataView throws RangeError on any read past the end of a table.
    if (error instanceof RangeError) throw new PdfError('font file is damaged or truncated');
    throw error;
  }
}

function read(data: Uint8Array): FontInfo {
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  if (!TRUETYPE.includes(view.getUint32(0))) {
    throw new PdfError('only fonts with TrueType outlines are supported');
  }

  const tables = new Map<string, DataView>();
  const count = view.getUint16(4);
  for (let i = 0; i < count; i++) {
    const record = 12 + i * 16;
    const tag = String.fromCharCode(...[0, 1, 2, 3].map((j) => view.getUint8(record + j)));
    const offset = view.getUint32(record + 8);
    const length = view.getUint32(record + 12);
    if (offset + length > data.length) throw new RangeError('table outside the file');
    tables.set(tag, new DataView(data.buffer, data.byteOffset + offset, length));
  }
  const table = (tag: string): DataView => {
    const found = tables.get(tag);
    if (!found) throw new PdfError(`font has no "${tag}" table`);
    return found;
  };
  if (tables.has('fvar')) throw new PdfError('variable fonts are not supported');

  const head = table('head');
  const hhea = table('hhea');
  const hmtx = table('hmtx');
  const loca = table('loca');
  table('glyf');
  const unitsPerEm = head.getUint16(18);
  const longLoca = head.getInt16(50) === 1;
  const glyphCount = table('maxp').getUint16(4);
  const metricCount = hhea.getUint16(34);
  if (unitsPerEm === 0 || metricCount === 0) throw new PdfError('font metrics are invalid');
  // Reading the last entry of each table now means later lookups cannot fail.
  hmtx.getUint16((metricCount - 1) * 4);
  if (longLoca) loca.getUint32(glyphCount * 4);
  else loca.getUint16(glyphCount * 2);

  const os2 = tables.get('OS/2');
  const ascent = hhea.getInt16(4);
  const post = tables.get('post');
  const offsetOf = (glyphId: number) =>
    longLoca ? loca.getUint32(glyphId * 4) : loca.getUint16(glyphId * 2) * 2;

  return {
    postScriptName: postScriptName(tables.get('name')) ?? 'Font',
    unitsPerEm,
    glyphCount,
    bbox: [head.getInt16(36), head.getInt16(38), head.getInt16(40), head.getInt16(42)],
    ascent,
    descent: hhea.getInt16(6),
    // sCapHeight exists from OS/2 version 2.
    capHeight: os2 && os2.getUint16(0) >= 2 ? os2.getInt16(88) : ascent,
    italicAngle: post ? post.getInt32(4) / 65536 : 0,
    fixedPitch: post ? post.getUint32(12) !== 0 : false,
    embedding: embeddingPermission(data),
    advanceWidth: (glyphId) => hmtx.getUint16(Math.min(glyphId, metricCount - 1) * 4),
    glyphLength: (glyphId) => offsetOf(glyphId + 1) - offsetOf(glyphId),
  };
}

/** Name ID 6 from the Windows (UTF-16BE) records. */
/** A Windows Unicode string of the name table, such as 1 (family) or 16 (typographic family). */
function nameString(name: DataView | undefined, id: number): string | undefined {
  if (!name) return undefined;
  const strings = name.getUint16(4);
  for (let i = 0; i < name.getUint16(2); i++) {
    const record = 6 + i * 12;
    if (name.getUint16(record) !== 3 || name.getUint16(record + 6) !== id) continue;
    const length = name.getUint16(record + 8);
    const offset = strings + name.getUint16(record + 10);
    let out = '';
    for (let j = 0; j + 1 < length; j += 2) out += String.fromCharCode(name.getUint16(offset + j));
    if (out) return out;
  }
  return undefined;
}

export interface FontFaceInfo {
  family: string;
  weight: number;
  style: 'normal' | 'italic';
}

/**
 * What a font file says it is: its typographic family (or its family), its weight from OS/2 and
 * whether it is italic. Reads TrueType and OpenType files alike; undefined if it says nothing.
 */
export function fontFace(data: Uint8Array): FontFaceInfo | undefined {
  try {
    const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
    const tables = new Map<string, DataView>();
    for (let i = 0; i < view.getUint16(4); i++) {
      const record = 12 + i * 16;
      const tag = String.fromCharCode(...[0, 1, 2, 3].map((j) => view.getUint8(record + j)));
      const offset = view.getUint32(record + 8);
      const length = view.getUint32(record + 12);
      if (offset + length <= data.length) {
        tables.set(tag, new DataView(data.buffer, data.byteOffset + offset, length));
      }
    }
    const name = tables.get('name');
    const family = nameString(name, 16) ?? nameString(name, 1);
    if (!family) return undefined;
    const os2 = tables.get('OS/2');
    const weight = os2 ? os2.getUint16(4) : 400;
    const italic = os2 ? (os2.getUint16(62) & 1) === 1 : false;
    return {
      family,
      weight: weight >= 1 && weight <= 1000 ? weight : 400,
      style: italic ? 'italic' : 'normal',
    };
  } catch (error) {
    if (error instanceof RangeError) return undefined;
    throw error;
  }
}

function postScriptName(name: DataView | undefined): string | undefined {
  if (!name) return undefined;
  const strings = name.getUint16(4);
  for (let i = 0; i < name.getUint16(2); i++) {
    const record = 6 + i * 12;
    if (name.getUint16(record) !== 3 || name.getUint16(record + 6) !== 6) continue;
    const length = name.getUint16(record + 8);
    const offset = strings + name.getUint16(record + 10);
    let out = '';
    for (let j = 0; j + 1 < length; j += 2) out += String.fromCharCode(name.getUint16(offset + j));
    if (out) return out;
  }
  return undefined;
}
