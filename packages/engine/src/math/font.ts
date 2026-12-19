// What math layout asks of a font (adr/0115): its MATH table and its glyphs, in font units. Layout only
// talks to this, so the table reader can change without touching layout.
import type { FontData, LoadedFont } from '../text/shape';
import {
  type GlyphConstruction,
  type MathConstants,
  type MathTable,
  readMathTable,
} from './ot-math';

export interface GlyphBox {
  advance: number;
  /** Above and below the baseline, positive up and down. */
  ascent: number;
  descent: number;
  /** The ink's left and right edges from the origin. */
  left: number;
  right: number;
}

export interface MathFont {
  id: string;
  loaded: LoadedFont;
  unitsPerEm: number;
  constants: MathConstants;
  /** The glyph for a code point, if the font has one. */
  glyph(code: number): number | undefined;
  box(glyph: number): GlyphBox;
  italicCorrection(glyph: number): number;
  topAccentAttachment(glyph: number): number | undefined;
  vertical(glyph: number): GlyphConstruction | undefined;
  horizontal(glyph: number): GlyphConstruction | undefined;
  minConnectorOverlap: number;
}

/** The font as math layout uses it, or undefined when it has no MATH table. */
export function mathFont(data: FontData, loaded: LoadedFont): MathFont | undefined {
  const table: MathTable | undefined = readMathTable(data.data);
  if (!table) return undefined;
  const boxes = new Map<number, GlyphBox>();
  return {
    id: data.id,
    loaded,
    unitsPerEm: loaded.unitsPerEm,
    constants: table.constants,
    glyph: (code) => loaded.font.glyph(code),
    box(glyph) {
      let box = boxes.get(glyph);
      if (!box) {
        // harfbuzz gives the top as yBearing and the height downwards, as a negative number.
        const extents = loaded.font.glyphExtents(glyph);
        box = {
          advance: loaded.font.glyphHAdvance(glyph),
          ascent: extents ? Math.max(0, extents.yBearing) : 0,
          descent: extents ? Math.max(0, -(extents.yBearing + extents.height)) : 0,
          left: extents ? extents.xBearing : 0,
          right: extents ? extents.xBearing + extents.width : 0,
        };
        boxes.set(glyph, box);
      }
      return box;
    },
    italicCorrection: (glyph) => table.italicCorrection(glyph) ?? 0,
    topAccentAttachment: (glyph) => table.topAccentAttachment(glyph),
    vertical: (glyph) => table.vertical(glyph),
    horizontal: (glyph) => table.horizontal(glyph),
    minConnectorOverlap: table.minConnectorOverlap,
  };
}
