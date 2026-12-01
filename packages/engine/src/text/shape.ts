// Shaping with HarfBuzz. Every glyph comes from here, never from a code point.
import type { GlyphRun, Paint } from '@pageloom/display-list';
import {
  BufferFlag,
  Direction,
  Face,
  Font,
  Blob as HbBlob,
  Buffer as HbBuffer,
  shape,
} from 'harfbuzzjs';
import { TextError } from './error';
import type { Coverage, TextRun } from './itemize';
import type { Script } from './script';

export interface FontData {
  id: string;
  data: Uint8Array;
  /** SHA-256 of `data` in hex, if the provider knows it: a font cache then need not work it out. */
  sha256?: string;
  /** The face the file holds, if it is not the one that was asked for. */
  substitute?: { weight: number; style: 'normal' | 'italic' };
}

export interface LoadedFont extends Coverage {
  unitsPerEm: number;
  glyphCount: number;
  /** Heights above and below the baseline in font units, both positive. */
  ascender: number;
  descender: number;
  font: Font;
}

/**
 * The number of glyphs, from the `maxp` table, read from the bytes themselves: harfbuzzjs keeps
 * the whole file in memory for good once a table is asked of it. Undefined if there is none.
 */
function glyphCountOf(data: Uint8Array): number | undefined {
  try {
    const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
    // A collection ("ttcf") starts with the places of its fonts; the first one is used.
    const start = view.getUint32(0) === 0x74746366 ? view.getUint32(12) : 0;
    for (let i = 0; i < view.getUint16(start + 4); i++) {
      const record = start + 12 + i * 16;
      // "maxp"; the count follows its four bytes of version.
      if (view.getUint32(record) !== 0x6d617870) continue;
      const offset = view.getUint32(record + 8);
      const length = view.getUint32(record + 12);
      // The shortest table, of version 0.5, is six bytes.
      if (length < 6 || offset + length > data.length) return undefined;
      return view.getUint16(offset + 4);
    }
  } catch (error) {
    // A read past the end of the file.
    if (!(error instanceof RangeError)) throw error;
  }
  return undefined;
}

export function loadFont({ id, data }: FontData): LoadedFont {
  // HarfBuzz accepts any bytes and gives an empty face for those that are not a font.
  const glyphCount = glyphCountOf(data);
  const face = new Face(new HbBlob(data));
  if (!glyphCount) throw new TextError(`font ${id} is not a font file`);
  const font = new Font(face);
  const extents = font.hExtents();
  return {
    id,
    unitsPerEm: face.upem,
    glyphCount,
    ascender: extents.ascender,
    descender: -extents.descender,
    font,
    covers: (code) => font.nominalGlyph(code) !== undefined,
  };
}

// Set on every buffer: HarfBuzz's own default language depends on the machine.
const LANGUAGES: Partial<Record<Script, string>> = {
  Arab: 'ar',
  Armn: 'hy',
  Beng: 'bn',
  Cyrl: 'ru',
  Deva: 'hi',
  Ethi: 'am',
  Geor: 'ka',
  Grek: 'el',
  Gujr: 'gu',
  Guru: 'pa',
  Hang: 'ko',
  Hani: 'zh',
  Hebr: 'he',
  Hira: 'ja',
  Kana: 'ja',
  Khmr: 'km',
  Knda: 'kn',
  Laoo: 'lo',
  Latn: 'en',
  Mlym: 'ml',
  Mymr: 'my',
  Orya: 'or',
  Sinh: 'si',
  Taml: 'ta',
  Telu: 'te',
  Thai: 'th',
};

// The most UTF-16 units the PDF writer accepts for one glyph.
const MAX_CLUSTER = 256;

// Reused for every run: buffers are only freed between tasks, so new ones would pile up.
const buffer = new HbBuffer();

export interface ShapeOptions {
  size: number;
  /** Left end of the run on its baseline. */
  x: number;
  y: number;
  color: Paint;
  /** BCP 47 tag of the text's language; by default a likely one for the run's script. */
  lang?: string;
}

/** Shapes one run of a line. Glyphs are placed and returned from left to right. */
export function shapeRun(
  text: string,
  run: TextRun,
  loaded: LoadedFont,
  { size, x, y, color, lang }: ShapeOptions,
): { glyphs: GlyphRun; width: number } {
  buffer.reset();
  // The whole line is passed, so letters at a run's edge still see their neighbours.
  buffer.addText(text, run.start, run.end - run.start);
  buffer.setDirection(run.level % 2 === 1 ? Direction.RTL : Direction.LTR);
  buffer.setScript(run.script ?? 'Zyyy');
  buffer.setLanguage(lang ?? ((run.script && LANGUAGES[run.script]) || 'und'));
  // Invisible characters get no glyph; their text joins a neighbouring cluster.
  buffer.setFlags(BufferFlag.REMOVE_DEFAULT_IGNORABLES);
  shape(loaded.font, buffer);
  const shaped = buffer.getGlyphInfosAndPositions();

  // A cluster's text ends where the next one in reading order starts. The first takes any
  // characters before it, so that none are lost.
  const starts = [...new Set(shaped.map((glyph) => glyph.cluster))].sort((a, b) => a - b);
  const offsets = new Map(starts.map((start, i) => [start, i === 0 ? 0 : start - run.start]));
  const own = text.slice(run.start, run.end);
  const texts = new Map(
    starts.map((start, i) => {
      const next = starts[i + 1];
      const end = next === undefined ? own.length : next - run.start;
      return [start, own.slice(offsets.get(start), end)];
    }),
  );
  if ([...texts.values()].some((cluster) => cluster.length > MAX_CLUSTER)) {
    throw new TextError(`more than ${MAX_CLUSTER} characters in one cluster`);
  }

  const glyphs: GlyphRun = {
    fontId: loaded.id,
    size,
    color,
    text: own,
    glyphs: new Uint16Array(shaped.length),
    x: new Float32Array(shaped.length),
    y: new Float32Array(shaped.length),
    clusters: new Uint32Array(shaped.length),
    direction: run.level % 2 === 1 ? 'rtl' : 'ltr',
    script: run.script ?? 'Zyyy',
    ...(lang !== undefined && { lang }),
  };
  const scale = size / loaded.unitsPerEm;
  let pen = x;
  for (const [i, glyph] of shaped.entries()) {
    if (glyph.codepoint === 0) {
      throw new TextError(`font ${loaded.id} has no glyph for "${texts.get(glyph.cluster)}"`);
    }
    glyphs.glyphs[i] = glyph.codepoint;
    glyphs.x[i] = pen + (glyph.xOffset ?? 0) * scale;
    glyphs.y[i] = y - (glyph.yOffset ?? 0) * scale;
    glyphs.clusters[i] = offsets.get(glyph.cluster) ?? 0;
    pen += (glyph.xAdvance ?? 0) * scale;
  }
  return { glyphs, width: pen - x };
}
