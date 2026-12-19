// Messages between the studio and its engine worker (docs/design/editor.md, "Never blocking"). A newer
// layout makes older ones stale: the worker answers them `stale` instead of with pages.
import type { JsonValue } from '@pageloom/core';

export type EngineRequest =
  | { kind: 'layout'; id: number; template: unknown; data: JsonValue }
  | { kind: 'draw'; id: number; layout: number; page: number; scale: number };

/** Where a block's box stands on a page, in points from the page's top-left corner. */
export interface PageBox {
  id: string;
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface PageInfo {
  /** In points. */
  width: number;
  height: number;
  /** The index in the template of the section the page belongs to. */
  section: number;
  /** The boxes of the blocks on the page, outermost first, for selecting by pointer. */
  boxes: PageBox[];
}

export interface EngineFailure {
  code: string;
  message: string;
}

export type EngineReply =
  | { kind: 'ready' }
  | { kind: 'laid-out'; id: number; pages: PageInfo[]; ms: number }
  | { kind: 'drawn'; id: number; bitmap: ImageBitmap; ms: number }
  | { kind: 'stale'; id: number }
  | { kind: 'failed'; id: number; error: EngineFailure };
