// The result of measuring and laying out, before pagination (docs/design/contracts.md, section 2).
import type { FlowOptions } from '@pageloom/core';
import type { GlyphRun, LinkTarget, Rect } from '@pageloom/display-list';

export type BoxKind = 'block' | 'line' | 'row' | 'cell' | 'inline' | 'atomic';

export type BreakKind = 'between-children' | 'between-lines' | 'between-rows' | 'inside-row';

export interface BreakOpportunity {
  /** y offset within the box where a break may happen. */
  at: number;
  /** 0 is ideal (between paragraphs); higher is worse (inside a table row). */
  cost: number;
  kind: BreakKind;
}

/** What a box asks of the paginator, which alone decides where pages break. */
export type KeepRules = FlowOptions & {
  /** Fewest rows of a table or list left at the bottom of a page, and taken to the next. */
  minRowsTop?: number;
  minRowsBottom?: number;
};

export interface LineBox {
  /** Top of the line, from the top of the box that holds it. */
  y: number;
  height: number;
  /** From the top of the line. */
  baseline: number;
  /** Positions are relative: x from the left of the box, y from the top of the line. */
  runs: GlyphRun[];
  /** UTF-16 offsets of the line within the box's text. */
  start: number;
  end: number;
  /** Clickable areas: x from the left of the box, y from the top of the line. */
  links?: { rect: Rect; target: LinkTarget }[];
}

/** `C` is what the box's plugin draws from. */
export interface LayoutBox<C = unknown> {
  /** Block ID, or block ID and a suffix for generated boxes such as rows and list items. */
  id: string;
  kind: BoxKind;
  /** Block type that made the box: it selects the plugin that splits and draws it. */
  type: string;
  /** Prepared by the plugin's `layout` and read by its `draw`. Plain data only. */
  content?: C;
  /** Points, from the top-left of the parent's content box. */
  x: number;
  y: number;
  width: number;
  height: number;
  /** For lines and atomic inline boxes. */
  baseline?: number;
  children: LayoutBox[];
  /** Text content. */
  lines?: LineBox[];
  breaks: BreakOpportunity[];
  keep: KeepRules;
  /** For inspection and hit testing. */
  source: { blockId: string; path: string };
}
