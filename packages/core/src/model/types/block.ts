import type {
  Align,
  Border,
  Box,
  Effect,
  Fill,
  Format,
  ImageAdjust,
  ImageFit,
  ImageSource,
  JsonObject,
  Paint,
  Stroke,
  Value,
  VerticalAlign,
  Width,
} from './common';
import type { FlowOptions, FormulaMode, ParagraphFormat, Run, Style } from './text';

export type StyleRule = { when: string; style: Style };

export type Caption = {
  kind: 'figure' | 'table' | 'equation';
  position: 'above' | 'below';
  runs: Run[];
  numbered: boolean;
};

export type BlockBase = {
  id: string;
  name?: string;
  style?: string;
  styleWhen?: StyleRule[];
  caption?: Caption;
  /** PDF outline entry. */
  bookmark?: boolean | string;
  /** Printed only, or shown on screen only (adr/0180). */
  layer?: 'print' | 'screen';
  effects?: Effect[];
  meta?: JsonObject;
} & FlowOptions;

export type Column = {
  /** Default `fill`. */
  width?: Width;
  min?: number;
  header?: Run[];
  /** Data path of a bound row's cell. */
  path?: string;
  /** Cell content of a bound row, in place of `path`. */
  cell?: Run[];
  /** Content of the footer row. */
  footer?: Run[];
  format?: Format;
  align?: Align;
};

export type TableCell = {
  blocks: Block[];
  colspan?: number;
  rowspan?: number;
  align?: Align;
  valign?: VerticalAlign;
  background?: Paint;
  borders?: Border;
};

export type RowHeight = { mode: 'auto' | 'min' | 'exact'; value?: number };

export type TableProps = {
  binding?: string;
  columns: Column[];
  /** Static rows. A cell covered by a merge is `null`. */
  rows?: (TableCell | null)[][];
  /** 0 to 3; default 1. */
  headerRows?: number;
  /** Default true. */
  repeatHeaderRows?: boolean;
  headerColumn?: boolean;
  /** Default `lastPage`. */
  footer?: 'lastPage' | 'everyPage' | 'none';
  rowHeights?: RowHeight[];
  carryForward?: string;
  continuationRows?: { top?: Run[]; bottom?: Run[] };
  /** Default true. */
  allowRowSplit?: boolean;
  /** Default 2. */
  minRowsTop?: number;
  /** Default 2. */
  minRowsBottom?: number;
  /** Default `row`. */
  whenEmpty?: 'row' | 'hide';
  /** The most columns `columnsFrom` may add. Default 12. */
  columnsFrom?: {
    binding: string;
    header: Run[];
    cell: Run[];
    insertAfter?: string;
    max?: number;
  };
  /** Bound rows in groups of equal `by` values, each with a heading and a subtotal row. */
  groups?: {
    by: string;
    header?: Run[];
    subtotal?: { label?: Run[]; columns: string[] };
  };
  rowStyleWhen?: StyleRule[];
};

export type ContainerProps = {
  children: Block[];
  gap?: number;
  align?: Align;
  padding?: Box;
  background?: Fill;
  border?: Border;
  /** Rounds the background's and border's corners; the border must be alike on every side (adr/0090). */
  cornerRadius?: number;
  /** Draws the box and what is in it at this opacity, each part on its own (adr/0090). */
  opacity?: number;
  /** Grid column count. */
  columns?: number;
  /** Widths of a row's or grid's columns; default equal fill. */
  widths?: Width[];
};

/** `gap` is the room between the picture and the text beside and below it, default 8 points. */
export type ImageWrap = { side: 'left' | 'right'; gap?: number };

export type Frame = { x: number; y: number; w: number; h: number; rotation?: number };

export type CanvasItem = {
  frame: Frame;
  block: Block;
  pushDown?: boolean;
  /**
   * Text in other items of the canvas whose frames it overlaps wraps around it, `gap` points away
   * (default 8); only paragraphs and headings that are items themselves wrap (adr/0220).
   */
  textWrap?: { gap?: number };
  /**
   * The ID of the block of another item of the canvas: text of this item's paragraph or heading
   * that its frame cannot hold continues there. That item holds an empty paragraph (adr/0225).
   */
  flowInto?: string;
  /**
   * Vertical text (adr/0227): the item's paragraph or heading is set in columns read top to
   * bottom, right to left. Han, kana and Hangul stand upright; other text is turned on its side.
   */
  writingMode?: 'vertical-rl';
  /** The studio does not move, resize or select it on the page; output ignores it (adr/0156). */
  locked?: boolean;
};

export type KeyValueItem = { label: Run[]; value: Run[] };

export type BlockContent =
  | {
      t: 'paragraph' | 'heading';
      level?: 1 | 2 | 3 | 4 | 5 | 6;
      runs: Run[];
      /** Direct formatting, applied over the named style. */
      paragraph?: ParagraphFormat;
    }
  | { t: 'list'; ordered: boolean; items: Block[][]; binding?: string }
  | ({ t: 'table' } & TableProps)
  | ({ t: 'stack' | 'row' | 'grid' } & ContainerProps)
  | { t: 'columns'; count: number; widths?: number[]; gap?: number; children: Block[] }
  | { t: 'canvas'; height: number | 'page'; children: CanvasItem[] }
  | {
      t: 'image';
      source: ImageSource;
      /** Width in the flow, in points; the height keeps the proportions (adr/0153). */
      width?: number;
      fit?: ImageFit;
      alt?: string;
      align?: { x: 'start' | 'center' | 'end'; y: 'start' | 'center' | 'end' };
      opacity?: number;
      cornerRadius?: number;
      maxDpi?: number;
      adjust?: ImageAdjust;
      /**
       * In a section's body, the picture stands at this side and the paragraphs after it wrap
       * beside it until its bottom; `width` is then required (adr/0219).
       */
      wrap?: ImageWrap;
    }
  | {
      t: 'formula';
      mode: FormulaMode;
      latex: string;
      /** The data path the LaTeX comes from; `latex` is then a sample (adr/0147). */
      binding?: string;
      display: 'block';
      numbered?: boolean;
    }
  | { t: 'qr' | 'barcode'; value: Value; symbology?: string; alt?: string }
  | {
      t: 'shape';
      kind: 'line' | 'rect' | 'ellipse' | 'path';
      d?: string;
      stroke?: Stroke;
      fill?: Paint;
      /** For `rect` only (adr/0090). */
      cornerRadius?: number;
      opacity?: number;
    }
  | {
      t: 'signature' | 'formField';
      /**
       * A form field's kind: text (the default), multiline, checkbox, choice (adr/0176) or radio: a
       * button per choice, the data's value picking one (adr/0231).
       */
      kind?: string;
      /** The data path the field starts from, which also names it in the PDF form. */
      field: string;
      /** What a screen reader and a tooltip say of the field; else its data path. */
      label?: string;
      /** The choices of a choice field or a radio group; a lone radio button has one. */
      options?: string[];
      /** In points; else the width it is given, and a height for its kind. */
      width?: number;
      height?: number;
      required?: boolean;
      readOnly?: boolean;
      maxLength?: number;
      /** The size of the text in points; else the template's text size. */
      fontSize?: number;
    }
  | {
      t: 'code';
      /** The code, or the data path of the code with `binding`. */
      code?: string;
      binding?: string;
      /** The language it is highlighted as (adr/0182). */
      language?: 'js' | 'ts' | 'json' | 'python' | 'sql' | 'shell' | 'html' | 'xml' | 'css';
      lineNumbers?: boolean;
      /** A font of the template, by ID: a monospaced one keeps columns. */
      font?: string;
    }
  | {
      t: 'chart';
      /** Charts of a list, and small data graphics of one number or a list (adr/0178, adr/0179). */
      kind: 'bar' | 'line' | 'pie' | 'progress' | 'sparkline' | 'rating' | 'kpi';
      binding: string;
      props?: JsonObject;
    }
  | {
      t: 'keyValue';
      layout: 'columns' | 'inline';
      labelWidth?: number;
      binding?: string;
      items?: KeyValueItem[];
    }
  | { t: 'address'; binding: string; country?: string; lines?: 'auto' | number }
  | {
      t: 'repeat';
      binding: string;
      where?: string;
      sortBy?: string;
      groupBy?: string;
      children: Block[];
    }
  | { t: 'if'; when: string; children: Block[]; else?: Block[] }
  | { t: 'component'; ref: string }
  | { t: 'toc'; levels: number[] }
  | { t: 'pageBreak'; ifLessThan?: number }
  | { t: 'horizontalRule' | 'sectionBreak' };

/** A third-party plugin block. The plugin owns `props`. */
export type PluginBlock = BlockBase & { t: `x-${string}/${string}`; props?: JsonObject };

export type BuiltInBlock = BlockBase & BlockContent;

export type Block = BuiltInBlock | PluginBlock;
