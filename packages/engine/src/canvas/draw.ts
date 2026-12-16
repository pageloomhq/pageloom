// The canvas backend: draws a display list without measuring or laying anything out. Glyphs are
// filled from HarfBuzz outlines, so no font has to be installed where the canvas is.
import {
  type Color,
  type DisplayList,
  type GlyphRun,
  type Paint,
  type PathData,
  toRgb,
} from '@pageloom/display-list';
import { checkDisplayList, checkGlyph, solidColor } from '@pageloom/pdf';
import { TextError } from '../text/error';
import type { LoadedFont } from '../text/shape';

/** The part of a 2D canvas context that is used. `P` is the canvas's path type. */
export interface CanvasSurface<P> {
  fillStyle: unknown;
  strokeStyle: unknown;
  lineWidth: number;
  lineCap: 'butt' | 'round' | 'square';
  lineJoin: 'miter' | 'round' | 'bevel';
  miterLimit: number;
  lineDashOffset: number;
  setLineDash(lengths: number[]): void;
  save(): void;
  restore(): void;
  translate(x: number, y: number): void;
  scale(x: number, y: number): void;
  transform(a: number, b: number, c: number, d: number, e: number, f: number): void;
  fillRect(x: number, y: number, width: number, height: number): void;
  fill(path: P, rule?: 'nonzero' | 'evenodd'): void;
  stroke(path: P): void;
  clip(path: P, rule?: 'nonzero' | 'evenodd'): void;
  globalAlpha: number;
  imageSmoothingEnabled: boolean;
  drawImage(image: never, x: number, y: number, width: number, height: number): void;
  createLinearGradient(x0: number, y0: number, x1: number, y1: number): CanvasGradientLike;
  createRadialGradient(
    x0: number,
    y0: number,
    r0: number,
    x1: number,
    y1: number,
    r1: number,
  ): CanvasGradientLike;
}

export interface CanvasGradientLike {
  addColorStop(offset: number, color: string): void;
}

export interface DrawOptions<P> {
  fonts: readonly LoadedFont[];
  /** Canvas pixels per point. */
  scale: number;
  /** Makes a path from SVG path data, such as `new Path2D(data)`. */
  createPath(data: string): P;
  /**
   * The images already decoded, by ID. Each is to be decoded from `forPreview` of its file and
   * without converting its colours, so that it is turned and coloured as in the PDF.
   */
  images?: ReadonlyMap<string, unknown>;
}

// Inks are shown as the plain conversion gives them, as the PDF reader does without a profile (adr/0130).
const css = (color: Color) =>
  `rgb(${toRgb(color)
    .map((part) => Math.round(part * 255))
    .join(', ')})`;

/** A fill as the canvas takes it; gradients in page space, as the PDF writer draws them. */
function fillStyle<P>(surface: CanvasSurface<P>, paint: Paint): unknown {
  if (paint.kind === 'solid') return css(solidColor(paint));
  const gradient =
    paint.kind === 'linear'
      ? surface.createLinearGradient(paint.from.x, paint.from.y, paint.to.x, paint.to.y)
      : surface.createRadialGradient(
          paint.center.x,
          paint.center.y,
          0,
          paint.center.x,
          paint.center.y,
          paint.radius,
        );
  for (const stop of paint.stops) gradient.addColorStop(stop.at, css(stop.color));
  return gradient;
}

const svg = ({ segments }: PathData) => segments.map((segment) => segment.join(' ')).join(' ');

/** Draws one page on a white background, with the page's top-left corner at the canvas origin. */
export function drawPage<P>(
  surface: CanvasSurface<P>,
  list: DisplayList,
  { fonts, scale, createPath, images }: DrawOptions<P>,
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

  const text = ({ fontId, size, color, glyphs, x, y }: GlyphRun) => {
    const font = fonts.find((candidate) => candidate.id === fontId);
    if (!font) throw new TextError(`unknown font: ${fontId}`);
    surface.fillStyle = css(solidColor(color));
    const unit = size / font.unitsPerEm;
    for (const [i, id] of glyphs.entries()) {
      checkGlyph(fontId, id, font.glyphCount);
      const path = outline(font, id);
      surface.save();
      surface.translate(x[i] as number, y[i] as number);
      // Outlines are in font units with y upwards.
      surface.scale(unit, -unit);
      surface.fill(path);
      surface.restore();
    }
  };

  checkDisplayList(list);
  const { width, height } = list.pageSize;
  // Saves of the list not yet restored, which an error would otherwise leave on the canvas.
  let saved = 0;
  surface.save();
  try {
    surface.scale(scale, scale);
    surface.fillStyle = 'rgb(255, 255, 255)';
    surface.fillRect(0, 0, width, height);
    for (const command of list.commands) {
      if (command.op === 'save') {
        surface.save();
        saved++;
      } else if (command.op === 'restore') {
        surface.restore();
        saved--;
      } else if (command.op === 'text') {
        text(command.run);
      } else if (command.op === 'transform') {
        const [a, b, c, d, e, f] = command.m;
        surface.transform(a, b, c, d, e, f);
      } else if (command.op === 'clip') {
        surface.clip(createPath(svg(command.path)), command.path.rule ?? 'nonzero');
      } else if (command.op === 'opacity') {
        // As in the PDF, it replaces what was set before.
        surface.globalAlpha = command.value;
      } else if (command.op === 'image') {
        const image = images?.get(command.assetId);
        if (image === undefined) throw new TextError(`unknown image: ${command.assetId}`);
        const { x, y, width: wide, height: high } = command;
        // As a PDF reader does: pixels are averaged where the picture is shown smaller than it
        // is, and not smoothed where it is enlarged.
        const { width: across = 0, height: down = 0 } = image as {
          width?: number;
          height?: number;
        };
        surface.imageSmoothingEnabled = across > wide * scale || down > high * scale;
        surface.drawImage(image as never, x, y, wide, high);
      } else if (command.op === 'pdfPage') {
        // The canvas cannot draw another PDF: a grey sheet marks where it is (adr/0054).
        surface.fillStyle = '#e6e6e6';
        surface.fillRect(command.x, command.y, command.width, command.height);
      } else if (command.op === 'path') {
        const { fill, stroke, path } = command;
        const shape = createPath(svg(path));
        if (fill) {
          surface.fillStyle = fillStyle(surface, fill);
          surface.fill(shape, path.rule ?? 'nonzero');
        }
        if (stroke) {
          surface.strokeStyle = css(solidColor(stroke.paint));
          surface.lineWidth = stroke.width;
          surface.lineCap = stroke.cap ?? 'butt';
          surface.lineJoin = stroke.join ?? 'miter';
          // The PDF default, which the writer keeps.
          surface.miterLimit = 10;
          surface.setLineDash(stroke.dash ?? []);
          surface.lineDashOffset = 0;
          surface.stroke(shape);
        }
      }
    }
  } finally {
    for (; saved >= 0; saved--) surface.restore();
  }
}
