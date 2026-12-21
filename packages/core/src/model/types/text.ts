import type { Format, ImageSource, Paint } from './common';

export type Marks = {
  bold?: boolean;
  italic?: boolean;
  underline?: boolean;
  strike?: boolean;
  script?: 'super' | 'sub';
  font?: string;
  size?: number;
  color?: string;
  highlight?: string;
  letterSpacing?: number;
  /** A URL, or `#blockId`. */
  link?: string;
  lang?: string;
  /** Divide the words that start in this text, or keep them whole, whatever the paragraph says. */
  hyphenate?: boolean;
  /**
   * A redaction label, such as `pii`: a render that asks for this label draws a black bar in
   * place of the text and writes none of it (adr/0216). Other renders show the text.
   */
  redact?: string;
  outline?: { width: number; paint: Paint };
  shadow?: { dx: number; dy: number; blur?: number; color: string };
};

export type FlowOptions = {
  keepTogether?: boolean;
  keepWithNext?: boolean;
  breakBefore?: 'page' | 'oddPage' | 'evenPage' | 'column';
  breakAfter?: 'page' | 'oddPage' | 'evenPage' | 'column';
  orphans?: number;
  widows?: number;
  allowSplit?: boolean;
  anchor?: 'flow' | 'bottomOfPage' | 'bottomOfLastPage';
  breakBeforeIfLessThan?: number | 'content';
};

export type TabStop = {
  position: number;
  kind: 'left' | 'center' | 'right' | 'decimal';
  leader?: 'none' | 'dot' | 'dash' | 'line';
};

export type ListStyle = {
  kind: 'bullet' | 'number' | 'check';
  level: number;
  format?: string;
  start?: number;
  restart?: boolean;
};

/** Paragraph settings, without flow options. */
export type ParagraphFormat = {
  align?: 'start' | 'center' | 'end' | 'justify';
  lineHeight?: number;
  spaceBefore?: number;
  spaceAfter?: number;
  indent?: { start?: number; end?: number; firstLine?: number; hanging?: number };
  tabStops?: TabStop[];
  /** Divide words at line ends, in the language of their text. */
  hyphenate?: boolean;
  direction?: 'ltr' | 'rtl' | 'auto';
  list?: ListStyle;
  /**
   * The first letter set large, down `lines` lines, with the text beside it (adr/0218). `gap` is
   * the room after it in points, default 4.
   */
  dropCap?: DropCap;
};

export type DropCap = { lines: number; gap?: number };

export type ParagraphStyle = ParagraphFormat & FlowOptions;

/** A named style. */
export type Style = Omit<Marks, 'redact'> &
  ParagraphStyle & { weight?: number; fallback?: string[] };

export type NumberStyle = '1' | 'i' | 'I' | 'a' | 'A';
export type NumberScope = 'document' | 'section' | 'record';
export type FormulaMode = 'math' | 'chem';
/** How a section numbers its footnotes (adr/0128). `*` counts `*`, `†`, `‡`, `§`, then doubles them. */
export type FootnoteSettings = {
  /** Default `section`. */
  numbering?: 'document' | 'section' | 'page';
  /** Default `1`. */
  format?: '1' | 'a' | 'i' | '*';
};

export type Run =
  | { r: 'text'; text: string; marks?: Marks }
  | { r: 'field'; path: string; format?: Format; marks?: Marks }
  /** With `binding`, the LaTeX is the text at that data path, and `latex` is only a sample (adr/0147). */
  | { r: 'formula'; mode: FormulaMode; latex: string; binding?: string }
  | { r: 'pageNumber' | 'pageCount'; format?: NumberStyle; scope?: NumberScope }
  | { r: 'runningTitle'; level: 1 | 2 | 3 }
  | { r: 'ref'; target: string; show: 'number' | 'title' | 'page' }
  /** A note at the foot of the page: its number stands here (adr/0128). Body text only, never nested. */
  | { r: 'footnote'; runs: Run[] }
  /** Generation time, passed in; never read from the clock. */
  | { r: 'now'; format: Format; timeZone?: string }
  | { r: 'image'; source: ImageSource; height: number }
  /**
   * Ruby (adr/0226): `text` set small above `base`, as furigana over kanji. Never broken inside;
   * the marks style both.
   */
  | { r: 'ruby'; base: string; text: string; marks?: Marks }
  | { r: 'break' };
