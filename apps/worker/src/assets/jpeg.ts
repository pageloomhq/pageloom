// JPEG without its metadata, and its EXIF orientation, read from the segments without decoding.

const APP0 = 0xe0;
const APP1 = 0xe1;
const APP14 = 0xee;
const COM = 0xfe;
const SOS = 0xda;

interface Segment {
  marker: number;
  start: number;
  end: number;
}

/** The segments before the scan, or `undefined` when the file is not laid out as a JPEG. */
function segments(bytes: Uint8Array): { list: Segment[]; scan: number } | undefined {
  const list: Segment[] = [];
  let at = 2;
  while (at + 4 <= bytes.length) {
    if (bytes[at] !== 0xff) return undefined;
    const marker = bytes[at + 1] as number;
    if (marker === 0xff) {
      at += 1;
      continue;
    }
    const length = ((bytes[at + 2] as number) << 8) | (bytes[at + 3] as number);
    if (length < 2 || at + 2 + length > bytes.length) return undefined;
    if (marker === SOS) return { list, scan: at };
    list.push({ marker, start: at, end: at + 2 + length });
    at += 2 + length;
  }
  return undefined;
}

/** EXIF orientation (1 to 8), or 1 when the file has none. */
export function orientation(bytes: Uint8Array): number {
  const found = segments(bytes);
  const app1 = found?.list.find(
    (s) =>
      s.marker === APP1 &&
      new TextDecoder('latin1').decode(bytes.subarray(s.start + 4, s.start + 10)) === 'Exif\0\0',
  );
  if (!app1) return 1;
  const tiff = app1.start + 10;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (tiff + 8 > app1.end) return 1;
  const little = bytes[tiff] === 0x49;
  const u16 = (at: number) => view.getUint16(at, little);
  const u32 = (at: number) => view.getUint32(at, little);
  const ifd = tiff + u32(tiff + 4);
  if (ifd + 2 > app1.end) return 1;
  const count = u16(ifd);
  for (let i = 0; i < count; i++) {
    const entry = ifd + 2 + i * 12;
    if (entry + 12 > app1.end) return 1;
    if (u16(entry) === 0x0112) {
      const value = u16(entry + 8);
      return value >= 1 && value <= 8 ? value : 1;
    }
  }
  return 1;
}

/**
 * The same JPEG without EXIF (GPS included), XMP, IPTC, ICC profiles and comments; the image data
 * is copied byte for byte. JFIF (APP0) and Adobe (APP14, which says how colours are stored) stay.
 */
export function stripJpeg(bytes: Uint8Array): Uint8Array | undefined {
  const found = segments(bytes);
  if (!found) return undefined;
  const kept = found.list.filter(
    (s) => !((s.marker > APP0 && s.marker <= 0xef && s.marker !== APP14) || s.marker === COM),
  );
  const parts = [bytes.subarray(0, 2), ...kept.map((s) => bytes.subarray(s.start, s.end))];
  parts.push(bytes.subarray(found.scan));
  const out = new Uint8Array(parts.reduce((sum, p) => sum + p.length, 0));
  let at = 0;
  for (const part of parts) {
    out.set(part, at);
    at += part.length;
  }
  return out;
}
