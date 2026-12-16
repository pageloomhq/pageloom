// Draws a page of a `PrintLayout` on any 2D canvas surface with the engine's canvas backend, so the
// preview is the PDF's display list drawn again: no layout here (adr/0112).
import { type CanvasSurface, drawCanvasPage, type LoadedFont, loadFont } from '@pageloom/engine';
import type { PrintLayout } from '@pageloom/print';

const loaded = new WeakMap<PrintLayout, LoadedFont[]>();

/** The layout's fonts, parsed once per layout. */
export function layoutFonts(layout: PrintLayout): LoadedFont[] {
  let fonts = loaded.get(layout);
  if (!fonts) {
    fonts = layout.fonts.map(loadFont);
    loaded.set(layout, fonts);
  }
  return fonts;
}

export interface DrawLayoutOptions<P> {
  /** Canvas pixels per point. */
  scale: number;
  /** Makes a path from SVG path data, such as `new Path2D(data)`. */
  createPath(data: string): P;
  /** The layout's images, decoded, by ID (see `decodeLayoutImages`). */
  images?: ReadonlyMap<string, unknown>;
}

/** The size of page `index` in points. */
export function pageSize(layout: PrintLayout, index: number): { width: number; height: number } {
  const page = layout.pages[index];
  if (!page) throw new RangeError(`The layout has no page ${index + 1}.`);
  return page.pageSize;
}

/** Draws page `index` on `surface`, white first, at `scale` pixels per point. */
export function drawLayoutPage<P>(
  surface: CanvasSurface<P>,
  layout: PrintLayout,
  index: number,
  { scale, createPath, images }: DrawLayoutOptions<P>,
): void {
  const { width, height } = pageSize(layout, index);
  const page = layout.pages[index];
  if (!page) return;
  surface.save();
  surface.fillStyle = 'white';
  surface.fillRect(0, 0, Math.ceil(width * scale), Math.ceil(height * scale));
  surface.restore();
  drawCanvasPage(surface, page, {
    fonts: layoutFonts(layout),
    scale,
    createPath,
    ...(images && { images }),
  });
}
