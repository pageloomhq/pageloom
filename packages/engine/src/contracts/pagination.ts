// Fragments and pages (docs/design/contracts.md, section 3). Only the paginator decides where pages
// break, and it records every decision.
import type { Box, NumberScope } from '@pageloom/core';
import type { Size } from '@pageloom/display-list';
import type { BreakOpportunity, LayoutBox } from './layout';

export interface Fragment {
  /** The part placed on this page. */
  box: LayoutBox;
  /** More of the block follows on the next page. */
  continues: boolean;
  /** Content repeated at the top of the next fragment, such as table header rows. */
  repeat?: LayoutBox[];
}

/** For each numbering scope, a page's number from 1 and the number of pages. */
export type PageNumbers = Record<NumberScope, { number: number; count: number }>;

/**
 * Content repeated on pages, which may show their numbers. Pages are broken using its height, and
 * `layout` is called for each page once the pages are counted. The engine rejects a box of another
 * height.
 */
export interface RunningBox {
  height: number;
  layout(numbers: PageNumbers): LayoutBox;
}

/** A header or footer for each kind of page. `first: null` shows nothing. */
export interface PageVariants {
  default?: RunningBox;
  first?: RunningBox | null;
  even?: RunningBox;
  last?: RunningBox;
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
  header: PageVariants;
  footer: PageVariants;
  underlay: RunningBox[];
  overlay: RunningBox[];
  numbering: NumberScope;
}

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
  | 'min-rows';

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

export interface PaginateContext {
  /** Index of the section's first page. */
  firstPage: number;
  record(decision: BreakDecision): void;
  /** Divides a box at one of its opportunities, using the plugin of the box's type. */
  split(box: LayoutBox, at: BreakOpportunity): [LayoutBox, LayoutBox];
}

export interface Paginator {
  paginate(tree: LayoutBox[], section: SectionSetup, ctx: PaginateContext): Page[];
}
