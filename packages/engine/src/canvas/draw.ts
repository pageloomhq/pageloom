// The canvas backend: draws a page's items without measuring or laying anything out. Glyphs are
// filled from HarfBuzz outlines, so no font has to be installed where the canvas is.
import {
  checkColor,
  checkFontSize,
  checkGlyph,
  checkNumbers,
  checkPageSize,
  type PdfColor,
  type PdfPage,
} from '@pageloom/pdf';
import { TextError } from '../text/error';
import type { LoadedFont } from '../text/shape';

/** The part of a 2D canvas context that is used. `P` is the canvas's path type. */
export interface CanvasSurface<P> {
  fillStyle: unknown;
  save(): void;
  restore(): void;
  translate(x: number, y: number): void;
  scale(x: number, y: number): void;
  fillRect(x: number, y: number, width: number, height: number): void;
  fill(path: P): void;
}

export interface DrawOptions<P> {
  fonts: readonly LoadedFont[];
  /** Canvas pixels per point. */
  scale: number;
  /** Makes a path from SVG path data, such as `new Path2D(data)`. */
  createPath(data: string): P;
}

const css = (colour: PdfColor) => `rgb(${colour.map((part) => Math.round(part * 255)).join(', ')})`;

/** Draws one page on a white background, with the page's top-left corner at the canvas origin. */
export function drawPage<P>(
  surface: CanvasSurface<P>,
  { width, height, items }: PdfPage,
  { fonts, scale, createPath }: DrawOptions<P>,
): void {
  const outlines = new Map<LoadedFont, Map<number, P>>();
  const outline = (font: LoadedFont, glyph: number): P => {
    let cache = outlines.get(font);
    if (!cache) {
      cache = new Map();
      outlines.set(font, cache);
    }
    let path = cache.get(glyph);
    if (path === undefined) {
      path = createPath(font.font.glyphToPath(glyph));
      cache.set(glyph, path);
    }
    return path;
  };

  checkPageSize(width, height);
  surface.save();
  try {
    surface.scale(scale, scale);
    surface.fillStyle = 'rgb(255, 255, 255)';
    surface.fillRect(0, 0, width, height);
    for (const item of items) {
      checkColor(item.fill);
      surface.fillStyle = css(item.fill);
      if (item.type === 'rect') {
        checkNumbers(item.x, item.y, item.width, item.height);
        surface.fillRect(item.x, item.y, item.width, item.height);
        continue;
      }
      const font = fonts.find((candidate) => candidate.id === item.fontId);
      if (!font) throw new TextError(`unknown font: ${item.fontId}`);
      checkFontSize(item.size);
      const unit = item.size / font.unitsPerEm;
      for (const { id, x, y } of item.glyphs) {
        checkGlyph(item.fontId, id, font.glyphCount);
        checkNumbers(x, y);
        const path = outline(font, id);
        surface.save();
        surface.translate(x, y);
        // Outlines are in font units with y upwards.
        surface.scale(unit, -unit);
        surface.fill(path);
        surface.restore();
      }
    }
  } finally {
    surface.restore();
  }
}
