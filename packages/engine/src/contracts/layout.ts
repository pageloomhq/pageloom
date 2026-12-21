// The result of measuring and laying out, before pagination (docs/design/contracts.md, section 2).
import type { FlowOptions } from '@pageloom/core';
import type {
  GlyphRun,
  LinkTarget,
  Paint,
  PathData,
  Rect,
  Stroke,
  StructureRole,
  TableScope,
} from '@pageloom/display-list';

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

/** A horizontal stroke on a line, rightwards from `x` and `y`, which are measured as its runs are. */
export interface LeaderLine {
  x: number;
  y: number;
  length: number;
  stroke: Stroke;
}

/**
 * Where the characters a line's runs draw stand in the text of the box, for hit testing and carets.
 * The text of a run is the text the paragraph shaped, in which runs of spaces are one; `origin` leads
 * back from it to the box's own text.
 */
export interface LineMap {
  /**
   * For each character of the part of the paragraph the line is in, and then for its end, the UTF-16
   * offset of that character in the box's text. Shared by the lines of the part.
   */
  origin: Uint32Array;
  /**
   * For each of the line's `runs`, the index in `origin` of the first character of its text; the
   * run's own `clusters` count from there. -1 for a hyphen added at the end of a line.
   */
  runs: number[];
  /** For each run, the x of its right edge: the glyphs have only their starts. */
  ends: number[];
}

/** A filled layer of a colour glyph (adr/0124). */
export interface ColourShape {
  path: PathData;
  fill: Paint;
}

export interface LineBox {
  /** Top of the line, from the top of the box that holds it, padding included. */
  y: number;
  height: number;
  /** From the top of the line. */
  baseline: number;
  /** Positions are relative: x from the left of the box, y from the top of the line. */
  runs: GlyphRun[];
  /** What fills the room tabs left empty (adr/0023). */
  leaders?: LeaderLine[];
  /** Underlines and strikes, drawn over the runs (adr/0030). */
  decorations?: LeaderLine[];
  /** Highlights: strokes as tall as the text, drawn under the runs (adr/0089). */
  highlights?: LeaderLine[];
  /**
   * The layers of colour glyphs, drawn right after the runs, bottom first, placed as the runs are
   * (adr/0124).
   */
  shapes?: ColourShape[];
  /** UTF-16 offsets of the line within the box's text. */
  start: number;
  end: number;
  /** Which character of the box's text each glyph of `runs` comes from. */
  map?: LineMap;
  /** Pictures set in the line: x from the left of the box, y from the top of the line (adr/0047). */
  images?: { assetId: string; x: number; y: number; width: number; height: number }[];
  /** Clickable areas: x from the left of the box, y from the top of the line. */
  links?: { rect: Rect; target: LinkTarget; text?: string }[];
}

/**
 * The type of a box the engine makes to hold others, such as a header of several blocks. It paints
 * nothing, and block types cannot start with `@`.
 */
export const GROUP_BOX_TYPE = '@group';

/** `C` is what the box's plugin draws from. */
export interface LayoutBox<C = unknown> {
  /**
   * The structure element of a box the engine makes for no block of its own, such as a row of a
   * table (adr/0050). A box of a block is tagged by its plugin.
   */
  tag?: { role: StructureRole; scope?: TableScope; colSpan?: number; rowSpan?: number };
  /** Block ID, or block ID and a suffix for generated boxes such as rows and list items. */
  id: string;
  kind: BoxKind;
  /** Block type that made the box: it selects the plugin that splits and draws it. */
  type: string;
  /** Prepared by the plugin's `layout` and read by its `draw`. Plain data only. */
  content?: C;
  /**
   * Points, from the top-left corner of the parent box; padding is already included. A box placed
   * on a page (in a fragment, header, footer, underlay or overlay) is measured from the page's.
   */
  x: number;
  y: number;
  width: number;
  height: number;
  /** For lines and atomic inline boxes. */
  baseline?: number;
  children: LayoutBox[];
  /**
   * Below 1, the box and everything in it are drawn at this opacity, each part on its own and
   * times any opacity it is already in (adr/0090).
   */
  opacity?: number;
  /**
   * Turns the box by `degrees`, clockwise as the page is read, about `centre` (from the box's top
   * left): a frame's `rotation`, about the frame's centre. Links and anchors inside are left out, as the
   * PDF places them in page space.
   */
  rotation?: { degrees: number; centre: { x: number; y: number } };
  /** Text content. */
  lines?: LineBox[];
  breaks: BreakOpportunity[];
  /**
   * The height of the rows a box adds at the foot of a part that ends at one of its breaks, such as a
   * table's carried total (adr/0074). The paginator keeps that room below the break it chooses.
   */
  breakFoot?: number;
  /**
   * Rows shown again at the top of every later part of this box, such as table header rows,
   * positioned from the box's top-left corner. `fragment` leaves them out of the children of later
   * parts and keeps this list on them. They do not count towards the minimum rows.
   */
  repeat?: LayoutBox[];
  keep: KeepRules;
  /** For inspection and hit testing. */
  source: { blockId: string; path: string };
}
