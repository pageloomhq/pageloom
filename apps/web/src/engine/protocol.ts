// Messages between the studio and its engine worker (docs/design/editor.md, "Never blocking"). A newer
// layout makes older ones stale: the worker answers them `stale` instead of with pages.
import type { JsonValue, MathRow } from '@pageloom/core';
import type { DesignIssue, DesignSettings } from '@pageloom/engine';
import type { FormulaMark } from '../editor/formula-model';

export type EngineRequest =
  /**
   * `edit`: lay out the designer's view, with fields as chips and caret positions for editable text;
   * `running` also while headers and footers are edited (their page numbers as chips).
   */
  | {
      kind: 'layout';
      id: number;
      template: unknown;
      data: JsonValue;
      edit?: boolean | 'running';
      /** Pages to draw as soon as the layout is done, each answered with `drawn` under this ID. */
      draw?: { pages: number[]; scale: number };
    }
  | { kind: 'draw'; id: number; layout: number; page: number; scale: number }
  /**
   * The design check (adr/0161): the template laid out as it prints, not the designer's view, with the
   * workspace's settings. It leaves the latest layout and its pages alone.
   */
  | { kind: 'check'; id: number; template: unknown; data: JsonValue; settings: DesignSettings }
  /**
   * The publish dialog's visual diffs (adr/0162): the published version (with its profile) and the draft,
   * both as they print, with the given pages (from 1) drawn side by side and their difference. It leaves the
   * latest layout and its pages alone.
   */
  | {
      kind: 'compare';
      id: number;
      before: { template: unknown; data: JsonValue; profile: string };
      /** Without a profile, the latest. */
      after: { template: unknown; data: JsonValue; profile?: string };
      pages: number[];
      scale: number;
    }
  /** One page (from 1) of a template as it prints, drawn alone; the latest layout stays as it is. */
  | {
      kind: 'thumbnail';
      id: number;
      template: unknown;
      data: JsonValue;
      page: number;
      scale: number;
    }
  /** The faces the worker may load, replacing the list before. */
  | { kind: 'fonts'; id: number; faces: CatalogFace[] }
  /** Where the workspace's pictures are, as `/v1/workspaces/:w/assets`; null for none. */
  | { kind: 'assets'; id: number; base: string | null }
  /** An embed token for the workspace's fonts and pictures (adr/0194); null for the session cookie. */
  | { kind: 'auth'; id: number; token: string | null }
  /** The formula editor's drawing of a math tree, with caret marks (adr/0159); not a page layout. */
  | { kind: 'formula'; id: number; tree: MathRow; size: number; display: boolean; scale: number };

/** A font face the editor can load on first use: built in, or one of the workspace's fonts. */
export interface CatalogFace {
  /** Unique; the file's URL path also names it. */
  id: string;
  family: string;
  weight: number;
  style: 'normal' | 'italic';
  /** Same-origin URL of the file. */
  url: string;
  /** Scripts the face is a fallback for, such as `Arab` or `Zmth` (math); built-in faces only. */
  scripts?: readonly string[];
}

/** Where a block's box stands on a page, in points from the page's top-left corner. */
export interface PageBox {
  id: string;
  x: number;
  y: number;
  width: number;
  height: number;
  /** For a picture: where it shows inside the box, in page points (for its resize handles). */
  picture?: { x: number; y: number; width: number; height: number };
}

/** A line of text the editor can place a caret in, in points from the page's top-left corner. */
export interface TextLine {
  y: number;
  height: number;
  baseline: number;
  /** The largest type size on the line: how tall the caret is, whatever the line spacing. */
  size?: number;
  /** Display offsets of the line within its block's shown text. */
  start: number;
  end: number;
  /** For each display offset from `start` to `end`, the x of a caret there. */
  xs: number[];
  /**
   * Lines with right-to-left text only: each offset's character as [left, right], flattened
   * (`[l0, r0, l1, r1, …]`, index 0 at `start`), for selections drawn as several rectangles.
   */
  spans?: number[];
  /** Lines with right-to-left text only: second caret places where the direction changes, `[i, x, …]` (i from `start`). */
  alt?: number[];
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

/** One page of a comparison: either side may be missing (a page on one side only). */
export interface ComparedPage {
  /** From 1. */
  page: number;
  before: ImageBitmap | null;
  after: ImageBitmap | null;
  /** The draft faded with every differing pixel marked; null unless both sides have the page. */
  diff: ImageBitmap | null;
  /** The share of pixels that differ, 0 to 1 (1 for a page on one side only). */
  share: number;
}

export interface EngineFailure {
  code: string;
  message: string;
}

export type EngineReply =
  | { kind: 'ready' }
  /** `pages` holds null for a page that is the same as in the layout sent before (same-pages.ts). */
  | { kind: 'laid-out'; id: number; pages: (PageInfo | null)[]; ms: number }
  | { kind: 'drawn'; id: number; page: number; bitmap: ImageBitmap; ms: number }
  | { kind: 'checked'; id: number; design: DesignIssue[]; ms: number }
  | { kind: 'stale'; id: number }
  | { kind: 'compared'; id: number; pages: ComparedPage[]; ms: number }
  /** `bitmap` is null when the template has fewer pages. */
  | { kind: 'thumbnail'; id: number; bitmap: ImageBitmap | null; pages: number; ms: number }
  /** Points: the drawing's size, its baseline from the top, and caret marks from its top-left corner. */
  | {
      kind: 'formula-drawn';
      id: number;
      bitmap: ImageBitmap;
      width: number;
      height: number;
      baseline: number;
      marks: FormulaMark[];
      ms: number;
    }
  /** Fonts asked for by a layout have arrived: laying out again shows them. `failed` lists families. */
  | { kind: 'fonts-loaded'; failed: string[] }
  | { kind: 'failed'; id: number; error: EngineFailure };
