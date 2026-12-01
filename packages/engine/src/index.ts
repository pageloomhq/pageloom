// Temporary spike exports: item 1.2 replaces them behind the public API.
export { type CanvasSurface, type DrawOptions, drawPage } from './canvas/draw';
export * from './contracts';
export { LayoutError } from './layout/error';
export {
  type Box,
  type LayoutNode,
  type LayoutOptions,
  type LayoutResult,
  layoutTree,
} from './layout/layout';
export { initLayout } from './layout/taffy';
export type { Direction } from './text/bidi';
export { TextError } from './text/error';
export { type Line, type LineOptions, shapeLine } from './text/line';
export { type FontData, type LoadedFont, loadFont } from './text/shape';
