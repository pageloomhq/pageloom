// Shaping with HarfBuzz. Every glyph comes from here, never from a code point.
import type { PdfGlyph } from '@pageloom/pdf';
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
}

export interface LoadedFont extends Coverage {
  unitsPerEm: number;
  glyphCount: number;
  /** Heights above and below the baseline in font units, both positive. */
  ascender: number;
  descender: number;
  font: Font;
}

export function loadFont({ id, data }: FontData): LoadedFont {
  const face = new Face(new HbBlob(data));
  // HarfBuzz accepts any bytes and gives an empty face for those that are not a font.
  const maxp = face.referenceTable('maxp');
  if (!maxp) throw new TextError(`font ${id} is not a font file`);
  const font = new Font(face);
  const extents = font.hExtents();
  return {
    id,
    unitsPerEm: face.upem,
    // Bytes 4 and 5 of the table, big-endian.
    glyphCount: ((maxp[4] ?? 0) << 8) | (maxp[5] ?? 0),
    ascender: extents.ascender,
    descender: -extents.descender,
    font,
    covers: (code) => font.nominalGlyph(code) !== undefined,
  };
}

// Set on every buffer: HarfBuzz's own default language depends on the machine.
const LANGUAGES: Record<Script, string> = { Latn: 'en', Deva: 'hi', Arab: 'ar' };

// The most UTF-16 units the PDF writer accepts for one glyph.
const MAX_CLUSTER = 256;

// Reused for every run: buffers are only freed between tasks, so new ones would pile up.
const buffer = new HbBuffer();

/**
 * Shapes one run and places its glyphs from `x` on the baseline `y`. Glyphs are returned from
 * left to right, and the first one drawn for a cluster carries the cluster's characters.
 */
export function shapeRun(
  text: string,
  run: TextRun,
  loaded: LoadedFont,
  { size, x, y }: { size: number; x: number; y: number },
): { glyphs: PdfGlyph[]; width: number } {
  buffer.reset();
  // The whole line is passed, so letters at a run's edge still see their neighbours.
  buffer.addText(text, run.start, run.end - run.start);
  buffer.setDirection(run.level % 2 === 1 ? Direction.RTL : Direction.LTR);
  buffer.setScript(run.script ?? 'Zyyy');
  buffer.setLanguage(run.script ? LANGUAGES[run.script] : 'und');
  // Invisible characters get no glyph; their text joins a neighbouring cluster.
  buffer.setFlags(BufferFlag.REMOVE_DEFAULT_IGNORABLES);
  shape(loaded.font, buffer);
  const shaped = buffer.getGlyphInfosAndPositions();

  // A cluster's text ends where the next cluster in reading order starts.
  const starts = [...new Set(shaped.map((glyph) => glyph.cluster))].sort((a, b) => a - b);
  const texts = new Map(
    starts.map((start, i) => [start, text.slice(start, starts[i + 1] ?? run.end)]),
  );
  if ([...texts.values()].some((cluster) => cluster.length > MAX_CLUSTER)) {
    throw new TextError(`more than ${MAX_CLUSTER} characters in one cluster`);
  }

  const scale = size / loaded.unitsPerEm;
  let pen = x;
  const glyphs = shaped.map((glyph, i) => {
    if (glyph.codepoint === 0) {
      throw new TextError(`font ${loaded.id} has no glyph for "${texts.get(glyph.cluster)}"`);
    }
    const placed: PdfGlyph = {
      id: glyph.codepoint,
      x: pen + (glyph.xOffset ?? 0) * scale,
      y: y - (glyph.yOffset ?? 0) * scale,
    };
    const cluster = texts.get(glyph.cluster);
    if (cluster && shaped[i - 1]?.cluster !== glyph.cluster) placed.text = cluster;
    pen += (glyph.xAdvance ?? 0) * scale;
    return placed;
  });
  return { glyphs, width: pen - x };
}
