// Small helpers for WordprocessingML. Units: Word counts twentieths of a point (twips) for lengths,
// half points for text sizes and EMUs (12,700 to the point) for pictures.

/** Text and attribute values with the five XML characters escaped, and control characters dropped. */
export function esc(value: string): string {
  let out = '';
  for (const char of value) {
    const code = char.codePointAt(0) as number;
    // XML 1.0 allows tab, newline and carriage return below the space only.
    if (code < 0x20 && code !== 0x09 && code !== 0x0a && code !== 0x0d) continue;
    if (code === 0xfffe || code === 0xffff) continue;
    if (char === '&') out += '&amp;';
    else if (char === '<') out += '&lt;';
    else if (char === '>') out += '&gt;';
    else if (char === '"') out += '&quot;';
    else if (char === "'") out += '&apos;';
    else out += char;
  }
  return out;
}

export const twips = (points: number) => Math.round(points * 20);
export const halfPoints = (points: number) => Math.round(points * 2);
export const emu = (points: number) => Math.round(points * 12_700);

/** `#rrggbb` as Word's `RRGGBB`; other colours (CMYK) have no Word form here. */
export function hex(color: string | undefined): string | undefined {
  if (!color?.startsWith('#') || color.length !== 7) return undefined;
  return color.slice(1).toUpperCase();
}

export const XML_HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';

export const NS =
  'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" ' +
  'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" ' +
  'xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" ' +
  'xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" ' +
  'xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"';
