// Shaping with HarfBuzz. Every glyph comes from here, never from a code point.
import type { GlyphRun, Paint, PathSegment } from '@pageloom/display-list';
import {
  BufferFlag,
  Direction,
  Face,
  Feature,
  Font,
  GlyphFlag,
  Blob as HbBlob,
  Buffer as HbBuffer,
  shape,
} from 'harfbuzzjs';
import { type ColourGlyphs, outlineSegments, readColour } from './colour';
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

/** In font units: the top of a stroke, upwards from the baseline, and how thick it is. */
export interface StrokeMetrics {
  top: number;
  thickness: number;
}

/** In font units: the size of the em that raised or lowered text is set at, and its way up. */
export interface ScriptMetrics {
  size: number;
  rise: number;
}

export interface LoadedFont extends Coverage {
  unitsPerEm: number;
  glyphCount: number;
  /** Heights above and below the baseline in font units, both positive. */
  ascender: number;
  descender: number;
  underline: StrokeMetrics;
  strikeout: StrokeMetrics;
  superscript: ScriptMetrics;
  subscript: ScriptMetrics;
  font: Font;
  /** The colour layers of a COLR version 0 font (adr/0124). */
  colour?: ColourGlyphs;
  /** Glyph outlines in font units, y up, made once each. */
  outline(glyph: number): readonly PathSegment[];
}

/**
 * A table of the font, read from the bytes themselves: harfbuzzjs keeps the whole file in memory
 * for good once a table is asked of it. Undefined if there is none of at least `shortest` bytes.
 */
export function tableOf(data: Uint8Array, tag: string, shortest: number): DataView | undefined {
  const wanted = [...tag].reduce((value, char) => value * 256 + char.charCodeAt(0), 0);
  try {
    const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
    // A collection ("ttcf") starts with the places of its fonts; the first one is used.
    const start = view.getUint32(0) === 0x74746366 ? view.getUint32(12) : 0;
    for (let i = 0; i < view.getUint16(start + 4); i++) {
      const record = start + 12 + i * 16;
      if (view.getUint32(record) !== wanted) continue;
      const offset = view.getUint32(record + 8);
      const length = view.getUint32(record + 12);
      if (length < shortest || offset + length > data.length) return undefined;
      return new DataView(data.buffer, data.byteOffset + offset, length);
    }
  } catch (error) {
    // A read past the end of the file.
    if (!(error instanceof RangeError)) throw error;
  }
  return undefined;
}

/**
 * A stroke from the two numbers a table gives for it. A font without them, or with numbers no text
 * can use, gets the stated shares of its em: a stroke is at most a quarter of the em thick, and no
 * more than the em from the baseline.
 */
function strokeMetrics(
  found: [top: number, thickness: number] | undefined,
  unitsPerEm: number,
  usual: number,
): StrokeMetrics {
  const [top, thickness] = found ?? [0, 0];
  const usable = thickness > 0 && thickness <= unitsPerEm / 4 && Math.abs(top) <= unitsPerEm;
  if (usable) return { top, thickness };
  return { top: usual * unitsPerEm, thickness: 0.05 * unitsPerEm };
}

/**
 * The size and rise a table gives for raised or lowered text. A font without them, or with numbers
 * no text can use, gets the stated shares of its em.
 */
function scriptMetrics(
  found: [size: number, rise: number] | undefined,
  unitsPerEm: number,
  usualRise: number,
): ScriptMetrics {
  const [size, rise] = found ?? [0, 0];
  const usable = size > 0 && size <= unitsPerEm && Math.abs(rise) <= unitsPerEm;
  // A rise of nothing, or the wrong way, would not raise or lower at all.
  if (usable && rise * usualRise > 0) return { size, rise };
  return { size: 0.65 * unitsPerEm, rise: usualRise * unitsPerEm };
}

export function loadFont({ id, data }: FontData): LoadedFont {
  // HarfBuzz accepts any bytes and gives an empty face for those that are not a font.
  // The shortest `maxp`, of version 0.5, is six bytes; the count follows the version.
  const glyphCount = tableOf(data, 'maxp', 6)?.getUint16(4);
  const face = new Face(new HbBlob(data));
  if (!glyphCount) throw new TextError(`font ${id} is not a font file`);
  const font = new Font(face);
  const extents = font.hExtents();
  const post = tableOf(data, 'post', 12);
  const os2 = tableOf(data, 'OS/2', 30);
  const colour = readColour(data);
  const outlines = new Map<number, PathSegment[]>();
  return {
    ...(colour && { colour }),
    outline(glyph) {
      let found = outlines.get(glyph);
      if (!found) {
        found = outlineSegments(font.glyphToPath(glyph));
        outlines.set(glyph, found);
      }
      return found;
    },
    id,
    unitsPerEm: face.upem,
    glyphCount,
    ascender: extents.ascender,
    descender: -extents.descender,
    underline: strokeMetrics(post && [post.getInt16(8), post.getInt16(10)], face.upem, -0.1),
    strikeout: strokeMetrics(os2 && [os2.getInt16(28), os2.getInt16(26)], face.upem, 0.3),
    superscript: scriptMetrics(os2 && [os2.getInt16(20), os2.getInt16(24)], face.upem, 0.35),
    subscript: scriptMetrics(os2 && [os2.getInt16(12), -os2.getInt16(16)], face.upem, -0.14),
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

/** A glyph as HarfBuzz gives it: lengths in font units, `cluster` the offset in the text shaped. */
export interface Glyph {
  codepoint: number;
  cluster: number;
  flags: number;
  xAdvance: number;
  xOffset: number;
  yOffset: number;
}

/** Cutting the run before this glyph's cluster would change how either side is shaped. */
export const isUnsafeToBreak = ({ flags }: Glyph): boolean =>
  (flags & GlyphFlag.UNSAFE_TO_BREAK) !== 0;

// Scripts whose letters join: spacing them would pull words apart.
const JOINED = new Set<Script>(
  'Adlm Arab Chrs Mand Mani Mong Nkoo Ougr Phag Phlp Rohg Sogd Syrc'.split(' '),
);

/** The letter spacing a run is set with, given that of its style. */
export const spacingOf = ({ script }: TextRun, letterSpacing: number): number =>
  script && JOINED.has(script) ? 0 : letterSpacing;

// The ligatures a font offers but the script does not need.
const NO_LIGATURES = ['liga', 'clig', 'dlig', 'hlig'].map((tag) => new Feature(tag, 0));

/**
 * Shapes one run. Glyphs are in the order drawn, from left to right. Spaced letters are not joined
 * into ligatures.
 */
export function shapeGlyphs(
  text: string,
  run: TextRun,
  loaded: LoadedFont,
  lang?: string,
  spaced = false,
): Glyph[] {
  buffer.reset();
  // The text around the run is passed too, so letters at its edges still see their neighbours.
  buffer.addText(text, run.start, run.end - run.start);
  buffer.setDirection(run.level % 2 === 1 ? Direction.RTL : Direction.LTR);
  buffer.setScript(run.script ?? 'Zyyy');
  buffer.setLanguage(lang ?? ((run.script && LANGUAGES[run.script]) || 'und'));
  // Invisible characters get no glyph; their text joins a neighbouring cluster.
  buffer.setFlags(BufferFlag.REMOVE_DEFAULT_IGNORABLES);
  shape(loaded.font, buffer, spaced ? NO_LIGATURES : undefined);
  const glyphs = buffer.getGlyphInfosAndPositions().map(
    (glyph): Glyph => ({
      codepoint: glyph.codepoint,
      cluster: glyph.cluster,
      flags: glyph.flags,
      xAdvance: glyph.xAdvance ?? 0,
      xOffset: glyph.xOffset ?? 0,
      yOffset: glyph.yOffset ?? 0,
    }),
  );

  // A cluster's text ends where the next one in reading order starts.
  const starts = [...new Set(glyphs.map((glyph) => glyph.cluster))].sort((a, b) => a - b);
  const clusterText = (i: number) =>
    text.slice(i === 0 ? run.start : starts[i], starts[i + 1] ?? run.end);
  if (starts.some((_, i) => clusterText(i).length > MAX_CLUSTER)) {
    throw new TextError(`more than ${MAX_CLUSTER} characters in one cluster`);
  }
  const missing = glyphs.find((glyph) => glyph.codepoint === 0);
  if (missing) {
    const found = clusterText(starts.indexOf(missing.cluster));
    throw new TextError(`font ${loaded.id} has no glyph for "${found}"`);
  }
  return glyphs;
}

export interface ShapeOptions {
  size: number;
  /** Left end of the run on its baseline. */
  x: number;
  y: number;
  color: Paint;
  /** BCP 47 tag of the text's language; by default a likely one for the run's script. */
  lang?: string;
}

/**
 * Places the glyphs of a run, or of a part of one that is safe to cut out: `run` says which text
 * they belong to.
 */
export function placeGlyphs(
  glyphs: readonly Glyph[],
  text: string,
  run: TextRun,
  loaded: LoadedFont,
  { size, x, y, color, lang }: ShapeOptions,
): { glyphs: GlyphRun; width: number } {
  const own = text.slice(run.start, run.end);
  // The first cluster takes any characters before it, so that none are lost.
  let first = Number.POSITIVE_INFINITY;
  for (const { cluster } of glyphs) first = Math.min(first, cluster);

  const placed: GlyphRun = {
    fontId: loaded.id,
    size,
    color,
    text: own,
    glyphs: new Uint16Array(glyphs.length),
    x: new Float32Array(glyphs.length),
    y: new Float32Array(glyphs.length),
    clusters: new Uint32Array(glyphs.length),
    direction: run.level % 2 === 1 ? 'rtl' : 'ltr',
    script: run.script ?? 'Zyyy',
    ...(lang !== undefined && { lang }),
  };
  const scale = size / loaded.unitsPerEm;
  let pen = x;
  for (const [i, glyph] of glyphs.entries()) {
    placed.glyphs[i] = glyph.codepoint;
    placed.x[i] = pen + glyph.xOffset * scale;
    placed.y[i] = y - glyph.yOffset * scale;
    placed.clusters[i] = glyph.cluster === first ? 0 : glyph.cluster - run.start;
    pen += glyph.xAdvance * scale;
  }
  return { glyphs: placed, width: pen - x };
}

/** Shapes one run of a line and places it. */
export function shapeRun(
  text: string,
  run: TextRun,
  loaded: LoadedFont,
  options: ShapeOptions,
): { glyphs: GlyphRun; width: number } {
  return placeGlyphs(shapeGlyphs(text, run, loaded, options.lang), text, run, loaded, options);
}
