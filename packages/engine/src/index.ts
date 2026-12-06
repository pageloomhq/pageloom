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
export {
  LATEST_PROFILE,
  PROFILES,
  type Profile,
  type ProfileSwitches,
  resolveProfile,
} from './profile';
export {
  generatePdf,
  type LaidOutDocument,
  layoutDocument,
  type PdfOptions,
  type RenderOptions,
  writeDocument,
} from './render/document';
export { RenderError, renderError } from './render/error';
export {
  checkRequires,
  compareVersions,
  computeRequires,
  isVersion,
  type Requires,
} from './requires';
export { assetOf } from './resolve/asset';
export { readPath, textOf } from './resolve/data';
export { checkFormat } from './resolve/format-value';
export { MOST_IMAGES } from './resources/images';
export {
  createMemoryResources,
  type MemoryFont,
  type MemoryImage,
  type MemoryPdf,
} from './resources/memory';
export type { Direction } from './text/bidi';
export { firstStrong } from './text/bidi';
export { TextError } from './text/error';
export { createFontCache, type FontCache } from './text/font-cache';
export { type Line, type LineOptions, shapeLine } from './text/line';
export { type FontData, type LoadedFont, loadFont } from './text/shape';
export { engineVersion } from './version';
