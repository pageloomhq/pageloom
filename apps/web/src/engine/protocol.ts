// Messages between the studio and its engine worker (docs/design/editor.md, "Never blocking"). A newer
// layout makes older ones stale: the worker answers them `stale` instead of with pages.
import type { JsonValue } from '@pageloom/core';

export type EngineRequest =
  /** `edit`: lay out the designer's view, with fields as chips and caret positions for editable text. */
  | {
      kind: 'layout';
      id: number;
      template: unknown;
      data: JsonValue;
      edit?: boolean;
      /** Pages to draw as soon as the layout is done, each answered with `drawn` under this ID. */
      draw?: { pages: number[]; scale: number };
    }
  | { kind: 'draw'; id: number; layout: number; page: number; scale: number };

/** Where a block's box stands on a page, in points from the page's top-left corner. */
export interface PageBox {
  id: string;
  x: number;
  y: number;
  width: number;
  height: number;
}

/** A line of text the editor can place a caret in, in points from the page's top-left corner. */
export interface TextLine {
  y: number;
  height: number;
  baseline: number;
  /** Display offsets of the line within its block's shown text. */
  start: number;
  end: number;
  /** For each display offset from `start` to `end`, the x of a caret there. */
  xs: number[];
}

/** The lines of a paragraph or heading on one page. */
export interface PageText {
  id: string;
  /** The box, for hits between lines. */
  x: number;
  y: number;
  width: number;
  height: number;
  lines: TextLine[];
}

export interface PageInfo {
  /** In points. */
  width: number;
  height: number;
  /** The index in the template of the section the page belongs to. */
  section: number;
  /** The boxes of the blocks on the page, outermost first, for selecting by pointer. */
  boxes: PageBox[];
  /** The text the editor edits on the page, in reading order. */
  texts: PageText[];
}

export interface EngineFailure {
  code: string;
  message: string;
}

export type EngineReply =
  | { kind: 'ready' }
  | { kind: 'laid-out'; id: number; pages: PageInfo[]; ms: number }
  | { kind: 'drawn'; id: number; page: number; bitmap: ImageBitmap; ms: number }
  | { kind: 'stale'; id: number }
  | { kind: 'failed'; id: number; error: EngineFailure };
