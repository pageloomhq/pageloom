import type { DataSchemaNode } from '../../data/schema';
import type { Block, CanvasItem } from './block';
import type { Box, ImageSource, JsonObject, PdfPageRef } from './common';
import type { FootnoteSettings, NumberScope, Run, Style } from './text';

export type PagePreset =
  | `A${0 | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10}`
  | `B${0 | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10}`
  | 'C4'
  | 'C5'
  | 'C6'
  | 'DL'
  | 'Letter'
  | 'Legal'
  | 'Tabloid'
  | 'Ledger'
  | 'Executive'
  | 'Statement'
  | 'JIS-B4'
  | 'JIS-B5'
  | 'Receipt58'
  | 'Receipt80';

export type PageSetup = {
  size: PagePreset | { width: number; height: number };
  /** Default `portrait`. */
  orientation?: 'portrait' | 'landscape';
  continuous?: boolean;
  margins: Box;
  firstPageMargins?: Partial<Box>;
  mirrored?: boolean;
  gutter?: { size: number; edge: 'left' | 'top' };
  headerDistance?: number;
  footerDistance?: number;
  background?: {
    color?: string;
    image?: ImageSource;
    pdf?: PdfPageRef;
    perPage?: 'all' | 'first' | 'rest';
  };
  bleed?: number;
  cropMarks?: boolean;
};

/** The pages of a section an underlay or overlay item stands on. `odd` and `even` count the document's pages. */
export type PageKind = 'all' | 'first' | 'rest' | 'odd' | 'even' | 'last';

/** An item of an underlay or overlay. Default `pages: 'all'`. */
/** Underlay and overlay items: text on every page does not wrap around them. */
export type PageItem = Omit<CanvasItem, 'textWrap' | 'flowInto' | 'writingMode'> & {
  pages?: PageKind;
};

/**
 * `null` shows nothing on those pages. On the last page of a section `last` wins, then `first` on
 * its first page, then `even` on even pages.
 */
export type HeaderFooterSet = {
  default?: Block[];
  first?: Block[] | null;
  even?: Block[] | null;
  last?: Block[] | null;
};

export type Section = {
  id: string;
  page: PageSetup;
  header?: HeaderFooterSet;
  footer?: HeaderFooterSet;
  underlay?: PageItem[];
  overlay?: PageItem[];
  body: Block[];
  orderBinding?: string;
  /** Default true. */
  linkToPrevious?: boolean;
  fitToPages?: number;
  when?: string;
  forEach?: string;
  /** Default `document`. */
  numbering?: NumberScope;
  /** The number of the section's first page, for `section` and `record` numbering. Default 1. */
  firstNumber?: number;
  footnotes?: FootnoteSettings;
  /** Numbers in the margin beside the lines of the body (adr/0181). */
  lineNumbers?: LineNumbers;
  meta?: JsonObject;
};

export type LineNumbers = {
  /** Show every n-th number. Default 1. */
  every?: number;
  /** Where counting starts again at 1. Default `page`. */
  restart?: 'page' | 'section' | 'document';
  /** From the text to the numbers' right edge, in points. Default 18. */
  distance?: number;
};

export type FontRef = {
  id: string;
  family: string;
  source: 'builtin' | 'google' | 'upload' | 'workspace';
  assetId?: string;
  weights?: number[];
  styles?: ('normal' | 'italic')[];
};

/** What the data must look like: a subset of JSON Schema (adr/0137, `checkDataSchema`). */
export type DataSchema = DataSchemaNode;

export type TemplateDocument = {
  formatVersion: 2;
  sections: Section[];
  styles?: Record<string, Style>;
  components?: Record<string, Block[]>;
  fonts?: FontRef[];
  computed?: Record<string, string>;
  dataSchema?: DataSchema;
  sampleData?: JsonObject;
  /** More named sample data, also the template's test cases (adr/0157). `sampleData` is the default. */
  sampleSets?: SampleSet[];
  /** The language of the template's own text, a BCP 47 tag such as `en` (adr/0173). */
  language?: string;
  /**
   * Text in other languages (adr/0173): language tag, then the ID of a paragraph or heading, then
   * the runs it shows in that language. A block without a translation keeps its own text.
   */
  translations?: Record<string, Record<string, Run[]>>;
  /** The data path whose value picks the language when the request names none, such as `customer.language`. */
  languageFrom?: string;
  /** The title a PDF reader shows; a request's own title wins (adr/0228). */
  title?: string;
  /**
   * Every PDF of the template is an accessible PDF/UA-1 file unless a request says otherwise
   * (adr/0228): it needs `title` and a language (`language` or `languageFrom`).
   */
  pdfUA?: '1';
  meta?: JsonObject;
};

export type SampleSet = { id: string; name: string; data: JsonObject };
