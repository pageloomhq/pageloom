// What the engine's own scripts, tests and benchmarks reach into, and a designer's canvas will. It has no
// stability promise: only `index.ts` is the public API (adr/0056).
export { type CanvasSurface, type DrawOptions, drawPage } from './canvas/draw';
export { LayoutError } from './layout/error';
export {
  type Box,
  type LayoutNode,
  type LayoutOptions,
  type LayoutResult,
  layoutTree,
} from './layout/layout';
export { initLayout } from './layout/taffy';
export * from './math/index';
export { readPath } from './resolve/data';
export { MOST_IMAGES } from './resources/images';
export type { Direction } from './text/bidi';
export { TextError } from './text/error';
export { type Line, type LineOptions, shapeLine } from './text/line';
export { type FontData, type LoadedFont, loadFont } from './text/shape';
