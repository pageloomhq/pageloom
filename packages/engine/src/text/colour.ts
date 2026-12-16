// Colour glyphs of COLR version 0 fonts, such as Twemoji: each glyph is a stack of other glyphs of the
// font, each filled with a colour of the palette (adr/0124). They are drawn as filled paths over the
// glyph itself, whose outline is empty, so the run keeps the text for search and copy.
import type { Color, GlyphRun, Paint, PathData, PathSegment } from '@pageloom/display-list';
import type { ColourShape } from '../contracts/layout';
import { tableOf } from './shape';

/** One layer: a glyph of the font, and its colour, or none for the text's own colour. */
export interface ColourLayer {
  glyph: number;
  color?: { rgb: Color; alpha: number };
}

export interface ColourGlyphs {
  /** The layers of a glyph, bottom first; undefined for a glyph with no colour. */
  layers(glyph: number): readonly ColourLayer[] | undefined;
}

/** The palette index that stands for the text's own colour. */
const FOREGROUND = 0xffff;

/** COLR version 0 with palette 0 of CPAL; undefined for a font without them, or another version. */
export function readColour(data: Uint8Array): ColourGlyphs | undefined {
  const colr = tableOf(data, 'COLR', 14);
  const cpal = tableOf(data, 'CPAL', 12);
  if (!colr || !cpal || colr.getUint16(0) !== 0) return undefined;
  try {
    const entries = cpal.getUint16(2);
    const records = cpal.getUint32(8);
    const first = cpal.getUint16(12);
    const palette: { rgb: Color; alpha: number }[] = [];
    for (let i = 0; i < entries; i++) {
      // Blue, green, red, alpha.
      const at = records + (first + i) * 4;
      palette.push({
        rgb: [cpal.getUint8(at + 2) / 255, cpal.getUint8(at + 1) / 255, cpal.getUint8(at) / 255],
        alpha: cpal.getUint8(at + 3) / 255,
      });
    }
    const bases = colr.getUint16(2);
    const baseAt = colr.getUint32(4);
    const layerAt = colr.getUint32(8);
    const layerCount = colr.getUint16(12);
    const byGlyph = new Map<number, [number, number]>();
    for (let i = 0; i < bases; i++) {
      const at = baseAt + i * 6;
      byGlyph.set(colr.getUint16(at), [colr.getUint16(at + 2), colr.getUint16(at + 4)]);
    }
    const made = new Map<number, ColourLayer[]>();
    return {
      layers(glyph) {
        const found = made.get(glyph);
        if (found) return found;
        const record = byGlyph.get(glyph);
        if (!record) return undefined;
        const [start, count] = record;
        const layers: ColourLayer[] = [];
        for (let i = start; i < Math.min(start + count, layerCount); i++) {
          const index = colr.getUint16(layerAt + i * 4 + 2);
          const color = index === FOREGROUND ? undefined : palette[index];
          if (index !== FOREGROUND && !color) continue;
          layers.push({ glyph: colr.getUint16(layerAt + i * 4), ...(color && { color }) });
        }
        made.set(glyph, layers);
        return layers;
      },
    };
  } catch (error) {
    // A table that points past its end: the font is drawn without colour.
    if (error instanceof RangeError) return undefined;
    throw error;
  }
}

/**
 * Path segments from HarfBuzz's SVG path data, in font units with y up: absolute M, L, Q, C and Z
 * only, which is all it writes. Quadratic curves become cubic ones.
 */
export function outlineSegments(svg: string): PathSegment[] {
  const out: PathSegment[] = [];
  let i = 0;
  let x = 0;
  let y = 0;
  const number = (): number => {
    while (svg[i] === ' ' || svg[i] === ',') i++;
    let end = i;
    while (end < svg.length && '0123456789.-+eE'.includes(svg[end] as string)) {
      // A sign starts a new number unless it follows an exponent.
      if (
        end > i &&
        (svg[end] === '-' || svg[end] === '+') &&
        !'eE'.includes(svg[end - 1] as string)
      )
        break;
      end++;
    }
    const value = Number(svg.slice(i, end));
    i = end;
    return value;
  };
  while (i < svg.length) {
    const command = svg[i] as string;
    i++;
    if (command === 'M' || command === 'L') {
      x = number();
      y = number();
      out.push([command, x, y]);
    } else if (command === 'Q') {
      const [cx, cy, ex, ey] = [number(), number(), number(), number()];
      out.push([
        'C',
        x + ((cx - x) * 2) / 3,
        y + ((cy - y) * 2) / 3,
        ex + ((cx - ex) * 2) / 3,
        ey + ((cy - ey) * 2) / 3,
        ex,
        ey,
      ]);
      [x, y] = [ex, ey];
    } else if (command === 'C') {
      const values = [number(), number(), number(), number(), number(), number()];
      out.push(['C', ...(values as [number, number, number, number, number, number])]);
      [x, y] = [values[4] as number, values[5] as number];
    } else if (command === 'Z') {
      out.push(['Z']);
    }
  }
  return out;
}

/** A font's glyph outlines as they are drawn, made once each. */
export interface Outlines {
  outline(glyph: number): readonly PathSegment[];
}

/**
 * The shapes that colour a run's glyphs, in order: for each colour glyph, its layers bottom first,
 * placed where the glyph is, in the run's units.
 */
export function colourShapes(
  run: GlyphRun,
  colour: ColourGlyphs,
  outlines: Outlines,
  unitsPerEm: number,
): ColourShape[] {
  const scale = run.size / unitsPerEm;
  const shapes: ColourShape[] = [];
  for (const [i, glyph] of run.glyphs.entries()) {
    const layers = colour.layers(glyph);
    if (!layers) continue;
    const [left, base] = [run.x[i] as number, run.y[i] as number];
    for (const layer of layers) {
      const segments = outlines.outline(layer.glyph).map((segment): PathSegment => {
        if (segment[0] === 'Z') return segment;
        const placed = (segment.slice(1) as number[]).map((v, j) =>
          j % 2 === 0 ? left + v * scale : base - v * scale,
        );
        return [segment[0], ...placed] as PathSegment;
      });
      if (segments.length === 0) continue;
      const fill: Paint = layer.color
        ? {
            kind: 'solid',
            color: layer.color.rgb,
            ...(layer.color.alpha < 1 && { opacity: layer.color.alpha }),
          }
        : run.color;
      const path: PathData = { segments };
      shapes.push({ path, fill });
    }
  }
  return shapes;
}
