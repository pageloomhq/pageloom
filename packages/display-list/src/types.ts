// The renderer-neutral drawing commands (docs/design/contracts.md, section 4). Lengths are points.
// Every position, path, glyph and paint is in the current user space: it starts with the origin at
// the top-left of the page and y downwards, and `transform` changes it. Backends convert.

export interface Point {
  x: number;
  y: number;
}

export interface Size {
  width: number;
  height: number;
}

export type Rect = Point & Size;

/**
 * `[a, b, c, d, e, f]` as in PDF and canvas: x' = a·x + c·y + e, y' = b·x + d·y + f. A `transform`
 * command applies it before the transforms already in force, until the matching `restore`.
 */
export type Matrix = [number, number, number, number, number, number];

/**
 * Red, green and blue from 0 to 1, sRGB; or cyan, magenta, yellow and black from 0 to 1, as the printer
 * reads them (DeviceCMYK, adr/0130).
 */
export type Color = Rgb | Cmyk;
export type Rgb = [number, number, number];
export type Cmyk = [number, number, number, number];

export interface ColorStop {
  /** Place along the gradient, from 0 to 1. */
  at: number;
  color: Color;
  /** From 0 to 1; default 1. */
  opacity?: number;
}

/**
 * Colours as they are drawn: the engine has already turned the template's paints into values.
 * Gradient points are in the user space of what is painted, so they follow its transforms. Pattern
 * fills are added with a new format version.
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
   * Origin of each glyph on its baseline. In a display list, in the current user space; in a layout
   * tree, x from the left of the box that holds the line and y from the top of the line, with the
   * run's gradient points measured the same way.
   */
  x: Float32Array;
  y: Float32Array;
  /**
   * UTF-16 offset into `text` of the cluster each glyph belongs to. A cluster's text runs from its
   * offset to the next larger offset in the run, or to the end of the text. In a run with glyphs,
   * one has offset 0, and no offset is inside a surrogate pair. A run may have no glyphs, such as
   * one of invisible characters only.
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
  // Appended, so that the numbers of the others stay (adr/0128).
  'Note',
] as const;

export type StructureRole = (typeof STRUCTURE_ROLES)[number];

/** What a header cell of a table heads: the cells below it, or those beside it. */
export type TableScope = 'Column' | 'Row';

export type LinkTarget = { url: string } | { blockId: string };

/** What a fillable form field takes (adr/0176). */
/** Content shown only when printed, or only on screen (adr/0180). */
export const LAYERS = ['print', 'screen'] as const;
export type Layer = (typeof LAYERS)[number];

export const FORM_FIELD_KINDS = [
  'text',
  'multiline',
  'checkbox',
  'choice',
  'signature',
  // Format 9: one button of a radio group (adr/0231).
  'radio',
] as const;
export type FormFieldKind = (typeof FORM_FIELD_KINDS)[number];

/** A field the reader of the PDF fills in, drawn as a widget over its box (adr/0176). */
export interface FormFieldSpec {
  /** The field's name in the PDF form, which a form's data is keyed by. */
  name: string;
  kind: FormFieldKind;
  /** What a text or choice field holds to begin with. */
  value?: string;
  /** Whether a check box is ticked to begin with. */
  checked?: boolean;
  /** The choices of a choice field, in order; for a radio button, those of its whole group. */
  options?: string[];
  /**
   * For a radio button, the choice it stands for, by its place in `options` (adr/0231). The buttons
   * of a page with the same name are one group, whose `value` is the choice made.
   */
  option?: number;
  /** What a screen reader and a tooltip say of the field. */
  label?: string;
  required?: boolean;
  readOnly?: boolean;
  /** The most characters a text field takes. */
  maxLength?: number;
  /** The size of the text typed in, in points. */
  fontSize?: number;
  /** The starting value as the engine laid it out, in page space: the field's appearance. */
  lines?: GlyphRun[];
}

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
  /**
   * A page of an uploaded PDF, drawn with its top-left corner at `x`, `y` at its own size
   * (`width` and `height`, as shown: turned and scaled by its user unit). `id` is in
   * `resources.pdfPages`. Added in format version 3 (adr/0054).
   */
  | { op: 'pdfPage'; id: string; x: number; y: number; width: number; height: number }
  /** `text`: the link's visible text, which a reader says (format 9, adr/0233). */
  | { op: 'link'; rect: Rect; target: LinkTarget; text?: string }
  | {
      op: 'beginTag';
      role: StructureRole;
      alt?: string;
      lang?: string;
      scope?: TableScope;
      /** Columns and rows a table cell spans, when more than one (adr/0174). */
      colSpan?: number;
      rowSpan?: number;
    }
  | { op: 'endTag' }
  /** A destination for links and bookmarks, at a point in the current user space. */
  | { op: 'anchor'; blockId: string; x: number; y: number }
  /** A fillable form field over a rectangle, in page space like a link (adr/0176). */
  | { op: 'field'; rect: Rect; field: FormFieldSpec }
  /** What follows, up to its end, is printed only, or shown on screen only (adr/0180). Not nested. */
  | { op: 'beginLayer'; layer: Layer }
  | { op: 'endLayer' };

/** One page. */
/** The most bleed a page may have: an inch. */
export const MAX_BLEED = 72;

/** Room printed outside the page, to be cut off (adr/0129). The page itself is the trim box. */
export interface PrintMarks {
  /** How far paint runs past each edge, in points. */
  bleed: number;
  /** `crop`: lines at the corners, outside the bleed, where the sheet is cut. */
  marks: 'none' | 'crop';
}

export interface DisplayList {
  pageSize: Size;
  /** Left out for a page without bleed or marks. */
  print?: PrintMarks;
  commands: DisplayCommand[];
  /**
   * The fonts, images and PDF pages the commands refer to. `pdfPages` is left out where there are none, so
   * lists made before format 3 stay equal to themselves.
   */
  resources: { fonts: string[]; images: string[]; pdfPages?: string[] };
}
