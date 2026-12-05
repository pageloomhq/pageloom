// What codes made of square modules do alike: how large they stand, and how they are drawn.
import type { Paint, PathSegment } from '@pageloom/display-list';
import {
  type DrawContext,
  type LayoutBox,
  type LayoutContext,
  renderError,
} from '@pageloom/engine';

/** The dark modules of a symbol, without its quiet zone. */
export interface Modules {
  across: number;
  down: number;
  /** Rectangles of dark modules, as column, row, length and height, one after another. */
  runs: readonly number[];
}

/**
 * The rectangles of a matrix given row by row, where anything but 0 is dark. Each row given is
 * `tall` modules high, as the rows of a PDF417 are three.
 */
export function toModules(
  cells: ArrayLike<number>,
  across: number,
  rows: number,
  tall = 1,
): Modules {
  const runs: number[] = [];
  for (let y = 0; y < rows; y++) {
    for (let x = 0; x < across; x++) {
      if (!cells[y * across + x]) continue;
      const from = x;
      while (x + 1 < across && cells[y * across + x + 1]) x++;
      runs.push(from, y * tall, x + 1 - from, tall);
    }
  }
  return { across, down: rows * tall, runs };
}

// The side of a module in points: where nothing sets a size, and the least that still scans.
export const MODULE = 1.5;
export const SMALLEST = 0.5;

/** The side of a module in points: usually, at the least, and at the most. */
export interface Scale {
  usual: number;
  least: number;
  most: number;
}

const SCALE: Scale = { usual: MODULE, least: SMALLEST, most: Number.POSITIVE_INFINITY };

/**
 * The width a symbol with `quiet` modules around it asks of its column. What shares the column
 * cannot squeeze it below its usual size; only a page or frame too narrow for that does.
 */
export function symbolSize({ across }: Modules, quiet: number, module = MODULE) {
  const usual = (across + 2 * quiet) * module;
  return { min: usual, max: usual };
}

export interface SymbolContent {
  color: Paint;
  /** The top left of the first module, from that of the box. */
  left: number;
  top: number;
  module: number;
  modules: Modules;
}

/**
 * A symbol in a frame keeps its shape, as large as fits, in the middle. In flow it stands at its
 * usual size, or smaller to fit the width.
 */
export function symbolBox(
  block: { id: string; t: string },
  { style, frameHeight }: LayoutContext,
  width: number,
  modules: Modules,
  quiet: number,
  { usual, least, most }: Scale = SCALE,
): LayoutBox<SymbolContent> {
  const { color, spaceBefore = 0, spaceAfter = 0 } = style;
  if (color.kind !== 'solid') {
    throw renderError('render.unsupported', block.id, 'Only solid colours.');
  }
  const across = modules.across + 2 * quiet;
  const down = modules.down + 2 * quiet;
  const module = Math.min(
    width / across,
    frameHeight === undefined ? usual : Math.min(frameHeight / down, most),
  );
  if (!(module >= least)) {
    const detail = 'It would be too small to scan: give it more room, or less to hold.';
    throw renderError('render.symbol', block.id, detail);
  }
  const framed = frameHeight !== undefined;
  return {
    id: block.id,
    type: block.t,
    kind: 'atomic',
    x: 0,
    y: 0,
    width,
    height: framed ? frameHeight : spaceBefore + down * module + spaceAfter,
    content: {
      color,
      left: (framed ? (width - across * module) / 2 : 0) + quiet * module,
      top: (framed ? (frameHeight - down * module) / 2 : spaceBefore) + quiet * module,
      module,
      modules,
    },
    children: [],
    breaks: [],
    keep: { allowSplit: false },
    source: { blockId: block.id, path: block.id },
  };
}

/** The dark modules as one filled path, so that no seams show between them. */
export function drawSymbol(
  { content }: LayoutBox<SymbolContent>,
  { origin, emit }: DrawContext,
): void {
  if (!content) return;
  const { color, module, modules } = content;
  const { runs } = modules;
  const segments: PathSegment[] = [];
  for (let i = 0; i < runs.length; i += 4) {
    const [column = 0, row = 0, length = 0, height = 0] = runs.slice(i, i + 4);
    const x = origin.x + content.left + column * module;
    const y = origin.y + content.top + row * module;
    const right = x + length * module;
    const bottom = y + height * module;
    segments.push(['M', x, y], ['L', right, y], ['L', right, bottom], ['L', x, bottom]);
    segments.push(['Z']);
  }
  emit({ op: 'path', path: { segments }, fill: color });
}
