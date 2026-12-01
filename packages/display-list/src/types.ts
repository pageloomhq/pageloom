// The renderer-neutral drawing commands (docs/design/contracts.md, section 4). Positions are points
// with the origin at the top-left of the page and y downwards; backends convert.

export interface Point {
  x: number;
  y: number;
}

export interface Size {
  width: number;
  height: number;
}

export type Rect = Point & Size;

/** `[a, b, c, d, e, f]` as in PDF and canvas: x' = a·x + c·y + e, y' = b·x + d·y + f. */
export type Matrix = [number, number, number, number, number, number];

/** Red, green and blue from 0 to 1, sRGB. */
export type Color = [number, number, number];

export interface ColorStop {
  /** Place along the gradient, from 0 to 1. */
  at: number;
  color: Color;
  /** From 0 to 1; default 1. */
  opacity?: number;
}

/**
 * Colours as they are drawn: the engine has already turned the template's paints into values and
 * placed gradients in page coordinates. Pattern fills are added with a new format version.
 */
export type Paint =
  | { kind: 'solid'; color: Color; opacity?: number }
  | { kind: 'linear'; from: Point; to: Point; stops: ColorStop[] }
  | { kind: 'radial'; center: Point; radius: number; stops: ColorStop[] };

/** Move, line, cubic curve (two control points, then the end) and close. */
export type PathSegment =
  | ['M', number, number]
  | ['L', number, number]
  | ['C', number, number, number, number, number, number]
  | ['Z'];

export interface PathData {
  segments: PathSegment[];
  /** Which parts are inside; default `nonzero`. */
  rule?: 'nonzero' | 'evenodd';
}

export interface Stroke {
  paint: Paint;
  width: number;
  /** Lengths of dashes and gaps, in turn. */
  dash?: number[];
  cap?: 'butt' | 'round' | 'square';
  join?: 'miter' | 'round' | 'bevel';
}

/**
 * Glyphs of one font, size, paint and direction. The arrays hold one entry per glyph, in the order
 * drawn (left to right), and have the same length.
 */
export interface GlyphRun {
  fontId: string;
  size: number;
  color: Paint;
  /** The characters the run draws, in reading order: used for search, copy and selection. */
  text: string;
  glyphs: Uint16Array;
  /**
   * Origin of each glyph on its baseline. In a display list, from the top-left of the page; in a
   * layout tree, x from the left of the box that holds the line and y from the top of the line.
   */
  x: Float32Array;
  y: Float32Array;
  /**
   * UTF-16 offset into `text` of the cluster each glyph belongs to. A cluster's text runs from its
   * offset to the next larger offset in the run.
   */
  clusters: Uint32Array;
  direction: 'ltr' | 'rtl';
  /** ISO 15924 code, such as `Arab`. */
  script: string;
  /** BCP 47 tag. */
  lang?: string;
}

/** PDF standard structure types, and `Artifact` for content that is not part of the document. */
export const STRUCTURE_ROLES = [
  'Document',
  'Sect',
  'Div',
  'H1',
  'H2',
  'H3',
  'H4',
  'H5',
  'H6',
  'P',
  'L',
  'LI',
  'Lbl',
  'LBody',
  'Table',
  'THead',
  'TBody',
  'TFoot',
  'TR',
  'TH',
  'TD',
  'Caption',
  'Figure',
  'Formula',
  'Link',
  'Span',
  'Artifact',
] as const;

export type StructureRole = (typeof STRUCTURE_ROLES)[number];

export type LinkTarget = { url: string } | { blockId: string };

export type DisplayCommand =
  | { op: 'save' }
  | { op: 'restore' }
  | { op: 'transform'; m: Matrix }
  | { op: 'clip'; path: PathData }
  | { op: 'opacity'; value: number }
  | { op: 'beginGroup'; softMask?: PathData | 'luminosity' }
  | { op: 'endGroup' }
  | { op: 'text'; run: GlyphRun }
  | { op: 'path'; path: PathData; fill?: Paint; stroke?: Stroke }
  | {
      op: 'image';
      assetId: string;
      x: number;
      y: number;
      width: number;
      height: number;
      /** Asset ID of an image used as the mask. */
      mask?: string;
    }
  | { op: 'link'; rect: Rect; target: LinkTarget }
  | { op: 'beginTag'; role: StructureRole; alt?: string; lang?: string }
  | { op: 'endTag' }
  /** A destination for links and bookmarks. */
  | { op: 'anchor'; blockId: string };

/** One page. */
export interface DisplayList {
  pageSize: Size;
  commands: DisplayCommand[];
  /** The fonts and images the commands refer to. */
  resources: { fonts: string[]; images: string[] };
}
