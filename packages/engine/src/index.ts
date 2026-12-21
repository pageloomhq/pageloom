// The engine's public API (docs/design/engine.md, "Public API"; adr/0056). Everything a host or a plugin
// may use is exported here; `internal.ts` holds the rest, with no promise that it stays.

// A picture's file as a canvas preview decodes it (`CanvasDrawOptions.images`; adr/0046).
export { forPreview } from '@pageloom/pdf';
// The canvas backend, for previews that match the PDF (adr/0112).
export {
  type CanvasSurface,
  type DrawOptions as CanvasDrawOptions,
  drawPage as drawCanvasPage,
} from './canvas/draw';
export type {
  DesignCheckOptions,
  DesignIssue,
} from './check/design-check';
export type { PixelSource, Pixels } from './check/scene';
export {
  DESIGN_RULES,
  type DesignMedium,
  type DesignRule,
  type DesignSettings,
  designDefaults,
} from './check/settings';
export * from './contracts';
export {
  type CaretRect,
  createTextIndex,
  type Hit,
  lineSlices,
  lineStops,
  type Region,
  type SelectionRect,
  type Slice,
  type Stop,
  type TextIndex,
  type TextPosition,
} from './edit';
// Formulas, for the formula block and hosts that preview one (adr/0117).
export {
  formulaLatex,
  formulaProblem,
  layoutFormula,
  layoutMath,
  type MathBox,
  type MathDrawOptions,
  type MathFont,
  type MathItem,
  mathCommands,
  mathFont,
  mathSymbolName,
  mathToMathml,
} from './math/index';
export {
  LATEST_PROFILE,
  PROFILES,
  type Profile,
  type ProfileSwitches,
  profileNotes,
  resolveProfile,
} from './profile';
export {
  generatePdf,
  type LaidOutDocument,
  layoutDocument,
  type MergeOptions,
  mergePdfFiles,
  type PdfOptions,
  type RenderOptions,
  type ResolvedDocument,
  type ResolvedSection,
  type WrittenDocument,
  writeDocument,
} from './render/document';
export {
  type EditOptions,
  type EditPage,
  editPdfFiles,
  type Rotation,
} from './render/edit-pdf';
export { RenderError, renderError } from './render/error';
export type { RenderReport, ReportAdjustment, Stage } from './render/report';
export {
  checkRequires,
  compareVersions,
  computeRequires,
  isVersion,
  type Requires,
} from './requires';
export { assetOf } from './resolve/asset';
export { textOf } from './resolve/data';
export { checkFormat, formatValue } from './resolve/format-value';
export { MATH_SCRIPT } from './resolve/math-font';
export type { OutlineEntry } from './resolve/outline';
export { presetSize } from './resolve/page';
export { type CopiedFiles, MOST_COPIED } from './resources/copied-pages';
export { nearestFace } from './resources/face';
export {
  createMemoryResources,
  type MemoryFont,
  type MemoryImage,
  type MemoryPdf,
} from './resources/memory';
export { firstStrong } from './text/bidi';
export { createFontCache, type FontCache } from './text/font-cache';
export { createLayoutCache, type LayoutCache, type LayoutCacheStats } from './text/layout-cache';
export { type LoadedFont, loadFont } from './text/shape';
export { engineVersion } from './version';
