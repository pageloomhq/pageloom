import { sha256 } from '../hash';
import type { ObjectBody } from '../object';
import { formatName, formatNumber, hex16, utf16Hex } from '../syntax';
import type { FontInfo } from './sfnt';
import { subsetFont } from './subset';

const SYMBOLIC = 4;
const FIXED_PITCH = 1;
const ITALIC = 64;
// Required by the font descriptor and not stored in TrueType fonts; viewers ignore it when embedded.
const STEM_V = 80;

/** Width in thousandths of the font size, rounded as it is written to the file. */
export function glyphWidth(info: FontInfo, glyphId: number): number {
  return Number(formatNumber((info.advanceWidth(glyphId) * 1000) / info.unitsPerEm));
}

export function toUnicodeCMap(unicode: ReadonlyMap<number, string>): string {
  const entries = [...unicode]
    .sort(([a], [b]) => a - b)
    .map(([glyphId, text]) => `<${hex16(glyphId)}> <${utf16Hex(text)}>`);
  const blocks: string[] = [];
  for (let i = 0; i < entries.length; i += 100) {
    const block = entries.slice(i, i + 100);
    blocks.push(`${block.length} beginbfchar\n${block.join('\n')}\nendbfchar\n`);
  }
  return [
    '/CIDInit /ProcSet findresource begin\n12 dict begin\nbegincmap\n',
    '/CIDSystemInfo << /Registry (Adobe) /Ordering (UCS) /Supplement 0 >> def\n',
    '/CMapName /Adobe-Identity-UCS def\n/CMapType 2 def\n',
    '1 begincodespacerange\n<0000> <FFFF>\nendcodespacerange\n',
    ...blocks,
    'endcmap\nCMapName currentdict /CMap defineresource pop\nend\nend\n',
  ].join('');
}

/** Six capital letters from the hash of the subset, as PDF requires for subset font names. */
async function subsetTag(subset: Uint8Array): Promise<string> {
  const digest = await sha256(subset);
  return String.fromCharCode(...digest.subarray(0, 6).map((byte) => 65 + (byte % 26)));
}

export interface UsedFont {
  data: Uint8Array;
  info: FontInfo;
  glyphs: ReadonlySet<number>;
  unicode: ReadonlyMap<number, string>;
  fallback: ReadonlyMap<number, string>;
}

/**
 * The objects of one Type0 font, in the order Type0, CIDFont, descriptor, font file, ToUnicode.
 * `ref(i)` is the reference to the object at index i.
 */
export async function fontObjects(
  subsetter: Uint8Array,
  { data, info, glyphs, unicode, fallback }: UsedFont,
  ref: (index: number) => string,
): Promise<ObjectBody[]> {
  const used = [...glyphs].sort((a, b) => a - b);
  // A font that may not be subset goes in whole, under its own name. Glyph numbers are the same.
  const whole = !info.embedding.subset;
  const file = whole ? data : await subsetFont(subsetter, data, used);
  const tag = whole ? '' : `${await subsetTag(file)}+`;
  const name = formatName(`${tag}${info.postScriptName}`);
  const scale = (value: number) => formatNumber((value * 1000) / info.unitsPerEm);

  // /W lists runs of consecutive glyph IDs: first [width width ...].
  const runs: string[] = [];
  for (let i = 0; i < used.length; ) {
    const first = used[i] as number;
    const widths: string[] = [];
    while (used[i] === first + widths.length) {
      widths.push(formatNumber(glyphWidth(info, used[i] as number)));
      i++;
    }
    runs.push(`${first} [${widths.join(' ')}]`);
  }

  const flags = SYMBOLIC | (info.fixedPitch ? FIXED_PITCH : 0) | (info.italicAngle ? ITALIC : 0);
  return [
    {
      dict: `/Type /Font /Subtype /Type0 /BaseFont ${name} /Encoding /Identity-H /DescendantFonts [${ref(1)}] /ToUnicode ${ref(4)}`,
    },
    {
      dict: `/Type /Font /Subtype /CIDFontType2 /BaseFont ${name} /CIDSystemInfo << /Registry (Adobe) /Ordering (Identity) /Supplement 0 >> /FontDescriptor ${ref(2)} /CIDToGIDMap /Identity /W [${runs.join(' ')}]`,
    },
    {
      dict: `/Type /FontDescriptor /FontName ${name} /Flags ${flags} /FontBBox [${info.bbox.map(scale).join(' ')}] /ItalicAngle ${formatNumber(info.italicAngle)} /Ascent ${scale(info.ascent)} /Descent ${scale(info.descent)} /CapHeight ${scale(info.capHeight)} /StemV ${STEM_V} /FontFile2 ${ref(3)}`,
    },
    { dict: `/Length1 ${file.length}`, stream: file },
    {
      dict: '',
      stream: new TextEncoder().encode(toUnicodeCMap(new Map([...fallback, ...unicode]))),
    },
  ];
}
