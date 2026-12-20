// Fragments and pages (docs/design/contracts.md, section 3). Only the paginator decides where pages
// break, and it records every decision.
import type { Box, NumberScope, PdfPageRef } from '@pageloom/core';
import type { PrintMarks, Size } from '@pageloom/display-list';
import type { BreakOpportunity, LayoutBox } from './layout';

export interface Fragment {
  /** The part placed on this page, with `x` and `y` from the page's top-left corner. */
  box: LayoutBox;
  /** More of the block follows on the next page. */
  continues: boolean;
  /**
   * Copies of the box's `repeat` rows, drawn at the top of this fragment when it continues an
   * earlier one. The paginator places them on the page and leaves room for them.
   */
  repeat?: LayoutBox[];
}

/** For each numbering scope, a page's number from 1 and the number of pages. */
export type PageNumbers = Record<NumberScope, { number: number; count: number }>;

/**
 * Content repeated on pages, which may show their numbers. Pages are broken using its height, found
 * with provisional numbers, and `layout` is called for each page once the pages are counted. A box
 * may be shorter; if one is taller, the engine breaks the pages again with its height (adr/0066).
 */
export interface RunningBox {
  height: number;
  layout(page: RunningPage): LayoutBox;
}

/** For each heading level, the text of the last heading of it that started on or before a page. */
export type RunningTitles = Partial<Record<1 | 2 | 3, string>>;

/** What a header, footer, underlay or overlay may show of its page (adr/0070). */
export interface RunningPage {
  numbers: PageNumbers;
  titles: RunningTitles;
}

/**
 * A header or footer for each kind of page; `null` shows nothing. On the last page of a section `last`
 * wins, then `first` on its first page, then `even` on even pages (adr/0067).
 */
export interface PageVariants {
  default?: RunningBox;
  first?: RunningBox | null;
  even?: RunningBox | null;
  last?: RunningBox | null;
}

/** A section's page setup with every size in points. */
export interface SectionSetup {
  id: string;
  size: Size;
  margins: Box;
  firstPageMargins?: Box;
  /** Swap the left and right margins on even pages. */
  mirrored: boolean;
  /** One page as long as its content. */
  continuous: boolean;
  /** From the top and bottom edges of the page. */
  headerDistance: number;
  footerDistance: number;
  /** Bleed and crop marks (adr/0129). */
  print?: PrintMarks;
  header: PageVariants;
  footer: PageVariants;
  underlay: RunningBox[];
  overlay: RunningBox[];
  numbering: NumberScope;
  /** The number of the first page in `section` and `record` numbering. */
  firstNumber: number;
  /** Numbers beside the body's lines (adr/0181). */
  lineNumbers?: { every: number; restart: 'page' | 'section' | 'document'; distance: number };
  /** Under the pages of the section, as `perPage` says. */
  background?: { pdf: PdfPageRef; perPage: 'all' | 'first' | 'rest' };
}

/**
 * The paginator fills `content`. After the pages of every section are counted, the engine lays out
 * the running boxes and sets `header`, `footer`, `underlay` and `overlay`, all positioned from the
 * page's top-left corner: a header at the header distance and a footer ending at the footer
 * distance, both at the left margin, and underlays and overlays where their own boxes say.
 */
export interface Page {
  /** From 0, within the document. */
  index: number;
  size: Size;
  content: Fragment[];
  header?: LayoutBox;
  footer?: LayoutBox;
  underlay: LayoutBox[];
  overlay: LayoutBox[];
  numbering: { number: number; label: string; scope: NumberScope };
  /** A page of an uploaded PDF drawn under everything else, at its own size from the top-left corner. */
  background?: { id: string; width: number; height: number };
  /** Bleed and crop marks, from the section (adr/0129). */
  print?: PrintMarks;
}

export type BreakReason =
  | 'overflow'
  | 'break-before'
  | 'break-after'
  | 'break-if-less-than'
  | 'keep-together'
  | 'keep-with-next'
  | 'orphans'
  | 'widows'
  | 'min-rows'
  /** A page left empty so that the box after it starts on an odd or even page. */
  | 'blank-page'
  /** The last page has too little room beside its own header and footer, so it holds only them. */
  | 'last-page';

/** One entry of the pagination trace: what ended a page, and where. */
export interface BreakDecision {
  /** Index of the page that was ended. */
  page: number;
  /** Box the break comes before or divides. */
  boxId: string;
  reason: BreakReason;
  /** The opportunity taken, if the box was divided. */
  at?: BreakOpportunity;
}

/** A keep rule that no page could honour, so the paginator went against it (adr/0065). */
export interface KeepIgnored {
  blockId: string;
  rule: 'keepTogether' | 'keepWithNext' | 'orphans' | 'widows' | 'minRows';
  /** Index of the page where it was ignored, in the document. */
  page: number;
}

export interface PaginateContext {
  /** Index of the section's first page. */
  firstPage: number;
  record(decision: BreakDecision): void;
  /** Told of each keep rule that had to be ignored. */
  adjust?(found: KeepIgnored): void;
  /** Divides a box at one of its opportunities, using the plugin of the box's type. */
  split(box: LayoutBox, at: BreakOpportunity): [LayoutBox, LayoutBox];
  /**
   * The boxes of the tree that are footnotes, by ID, and the rule above them (adr/0128). They stand at
   * the foot of the page where a link to them stands, not in the flow.
   */
  notes?: { ids: ReadonlySet<string>; rule?: string };
}

export interface Paginator {
  paginate(tree: LayoutBox[], section: SectionSetup, ctx: PaginateContext): Page[];
}
