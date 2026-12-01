// Turns positioned items into page operators. It converts coordinates and never moves anything.
import { PdfError } from './error';
import { glyphWidth } from './font/embed';
import type { FontInfo } from './font/sfnt';
import { formatNumber, hex16, utf16Hex } from './syntax';

/** Red, green and blue from 0 to 1. */
export type PdfColor = [number, number, number];

export interface PdfGlyph {
  id: number;
  /** Origin of the glyph on its baseline, from the top-left of the page. */
  x: number;
  y: number;
  /**
   * The characters of a cluster, used for search and copy. Set it on the first glyph drawn for
   * the cluster; the following glyphs without text belong to the same cluster.
   */
  text?: string;
}

export type PdfItem =
  | { type: 'rect'; x: number; y: number; width: number; height: number; fill: PdfColor }
  | { type: 'text'; fontId: string; size: number; fill: PdfColor; glyphs: PdfGlyph[] };

export interface PdfPage {
  width: number;
  height: number;
  items: PdfItem[];
}

export interface FontSlot {
  name: string;
  info: FontInfo;
}

export interface FontUse {
  glyphs: Set<number>;
  /** Text of glyphs that stand for it alone: the ToUnicode map. The first one wins. */
  unicode: Map<number, string>;
  /** Cluster text for the first glyph of a longer cluster, if it never appears alone. */
  fallback: Map<number, string>;
}

// The page size limit of PDF 1.7.
const MAX_PAGE = 14400;
// Longest destination string a ToUnicode entry may hold, in UTF-16 units.
const MAX_GLYPH_TEXT = 256;

// Soft hyphens, joiners, direction controls and variation selectors.
const INVISIBLE: readonly (readonly [number, number])[] = [
  [0xad, 0xad],
  [0x34f, 0x34f],
  [0x61c, 0x61c],
  [0x200b, 0x200f],
  [0x202a, 0x202e],
  [0x2060, 0x206f],
  [0xfe00, 0xfe0f],
  [0xfeff, 0xfeff],
  [0xe0000, 0xe0fff],
];

function hasInvisible(text: string): boolean {
  return [...text].some((char) => {
    const code = char.codePointAt(0) ?? 0;
    return INVISIBLE.some(([from, to]) => code >= from && code <= to);
  });
}

function fillOperator(color: PdfColor): string {
  if (color.length !== 3 || !color.every((c) => c >= 0 && c <= 1)) {
    throw new PdfError('colour components must be from 0 to 1');
  }
  return `${color.map(formatNumber).join(' ')} rg\n`;
}

/** `known` is the use of each font on earlier pages; it is not changed. */
export function pageContent(
  { width, height, items }: PdfPage,
  fonts: ReadonlyMap<string, FontSlot>,
  known: ReadonlyMap<string, FontUse>,
): { content: string; used: Map<string, FontUse> } {
  for (const side of [width, height]) {
    if (!(side > 0 && side <= MAX_PAGE)) throw new PdfError(`invalid page size: ${side}`);
  }
  const used = new Map<string, FontUse>();
  let content = '';
  for (const item of items) {
    if (item.type === 'rect') {
      const box = [item.x, height - item.y - item.height, item.width, item.height];
      content += `${fillOperator(item.fill)}${box.map(formatNumber).join(' ')} re\nf\n`;
      continue;
    }
    const font = fonts.get(item.fontId);
    if (!font) throw new PdfError(`unknown font: ${item.fontId}`);
    if (!(item.size > 0)) throw new PdfError(`invalid font size: ${item.size}`);
    if (item.glyphs.length === 0) continue;

    let use = used.get(item.fontId);
    if (!use) {
      use = { glyphs: new Set(), unicode: new Map(), fallback: new Map() };
      used.set(item.fontId, use);
    }
    content += `${fillOperator(item.fill)}BT\n/${font.name} ${formatNumber(item.size)} Tf\n`;

    // One TJ array per baseline. The pen follows the numbers as written, so rounding never adds up.
    const unit = Number(formatNumber(item.size)) / 1000;
    let baseline: string | undefined;
    let pen = 0;
    let shown: string[] = [];
    const flush = () => {
      if (shown.length > 0) content += `[${shown.join(' ')}] TJ\n`;
      shown = [];
    };
    // Whether the current cluster is wrapped in a span that states its text.
    let marked = false;
    const endMark = () => {
      if (!marked) return;
      flush();
      content += 'EMC\n';
      marked = false;
    };
    for (const [index, { id, x, y, text }] of item.glyphs.entries()) {
      if (!Number.isInteger(id) || id < 0 || id >= font.info.glyphCount) {
        throw new PdfError(`font ${item.fontId} has no glyph ${id}`);
      }
      if (text) {
        endMark();
        if (text.length > MAX_GLYPH_TEXT) throw new PdfError('too much text for one glyph');
        const hex = utf16Hex(text); // also rejects lone surrogates
        const next = item.glyphs[index + 1];
        // Text with invisible characters must not become what the glyph stands for elsewhere.
        const alone = (!next || Boolean(next.text)) && !hasInvisible(text);
        const mapped = known.get(item.fontId)?.unicode.get(id) ?? use.unicode.get(id);
        if (alone && mapped === undefined) use.unicode.set(id, text);
        if (!alone && !use.fallback.has(id)) use.fallback.set(id, text);
        // One map entry per glyph cannot describe these, so the page states the text itself.
        if (!alone || (mapped !== undefined && mapped !== text)) {
          flush();
          content += `/Span << /ActualText <FEFF${hex}> >> BDC\n`;
          marked = true;
        }
      }
      const line = formatNumber(height - y);
      const at = formatNumber(x);
      if (line !== baseline) {
        flush();
        content += `1 0 0 1 ${at} ${line} Tm\n`;
        baseline = line;
        pen = Number(at);
      } else {
        const adjust = formatNumber((pen - x) / unit);
        if (adjust !== '0') {
          shown.push(adjust);
          pen -= Number(adjust) * unit;
        }
      }
      shown.push(`<${hex16(id)}>`);
      pen += glyphWidth(font.info, id) * unit;

      use.glyphs.add(id);
    }
    endMark();
    flush();
    content += 'ET\n';
  }
  return { content, used };
}
