// Design mode tools (build item 4.5, docs/design/editor.md, "Design mode"): moving and resizing canvas
// items with snapping to margins, the page centre and other items, nudging, aligning and
// distributing. Everything works on page rectangles in points and turns into frame changes, so the
// canvas's own origin never matters.
import { type Frame, moveBlock, type TemplateDocument } from '@pageloom/core';
import type { Tree } from './tree';
import { blockOf } from './typing';

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** A frame change: moves and, for resizing, a new size. */
export interface Change {
  dx: number;
  dy: number;
  dw?: number;
  dh?: number;
}

/** A snap line drawn while dragging: vertical at `x`, or horizontal at `y`, along a span. */
export type Guide =
  | { axis: 'x'; at: number; from: number; to: number }
  | { axis: 'y'; at: number; from: number; to: number };

/** Snapping reaches this many screen pixels; divide by the zoom scale for points. */
export const SNAP_PX = 5;
/** Arrow keys move items by 1 point, with Shift by 10. */
export const NUDGE = 1;
export const NUDGE_FAR = 10;
/** Items never get smaller than this, in points. */
export const SMALLEST = 4;

export function boundsOf(rects: readonly Rect[]): Rect | null {
  if (rects.length === 0) return null;
  const left = Math.min(...rects.map((r) => r.x));
  const top = Math.min(...rects.map((r) => r.y));
  const right = Math.max(...rects.map((r) => r.x + r.w));
  const bottom = Math.max(...rects.map((r) => r.y + r.h));
  return { x: left, y: top, w: right - left, h: bottom - top };
}

const stops = (r: Rect, axis: 'x' | 'y') =>
  axis === 'x' ? [r.x, r.x + r.w / 2, r.x + r.w] : [r.y, r.y + r.h / 2, r.y + r.h];

/**
 * How far to shift a moving rectangle so that one of its edges or its centre meets a line of the
 * page (margins, centre, edges) or of another item, if one is within `threshold` points.
 */
export function snapMove(
  moving: Rect,
  others: readonly Rect[],
  page: { w: number; h: number },
  content: Rect,
  threshold: number,
): { dx: number; dy: number; guides: Guide[] } {
  const lines = (axis: 'x' | 'y') => {
    const own = axis === 'x' ? [0, page.w / 2, page.w] : [0, page.h / 2, page.h];
    return [...own, ...stops(content, axis), ...others.flatMap((r) => stops(r, axis))];
  };
  const best = (axis: 'x' | 'y') => {
    let found: { shift: number; at: number } | null = null;
    for (const line of lines(axis)) {
      for (const stop of stops(moving, axis)) {
        const shift = line - stop;
        if (Math.abs(shift) <= threshold && (!found || Math.abs(shift) < Math.abs(found.shift)))
          found = { shift, at: line };
      }
    }
    return found;
  };
  const x = best('x');
  const y = best('y');
  const placed = { ...moving, x: moving.x + (x?.shift ?? 0), y: moving.y + (y?.shift ?? 0) };
  const guides: Guide[] = [];
  // A guide spans the moving item and every item that shares the line.
  if (x) {
    const sharing = [placed, ...others.filter((r) => stops(r, 'x').some((s) => near(s, x.at)))];
    const span = boundsOf(sharing) as Rect;
    guides.push({
      axis: 'x',
      at: x.at,
      from: Math.min(span.y, 0),
      to: Math.max(span.y + span.h, page.h),
    });
  }
  if (y) {
    const sharing = [placed, ...others.filter((r) => stops(r, 'y').some((s) => near(s, y.at)))];
    const span = boundsOf(sharing) as Rect;
    guides.push({
      axis: 'y',
      at: y.at,
      from: Math.min(span.x, 0),
      to: Math.max(span.x + span.w, page.w),
    });
  }
  return { dx: x?.shift ?? 0, dy: y?.shift ?? 0, guides };
}

const near = (a: number, b: number) => Math.abs(a - b) < 0.01;

/** A resize handle: which edges it moves. */
export type Handle = 'n' | 'ne' | 'e' | 'se' | 's' | 'sw' | 'w' | 'nw';
export const HANDLES: Handle[] = ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w'];

/**
 * The rectangle after dragging a handle by (dx, dy). Corner handles keep the proportions with
 * `keepRatio` (Shift); the size never goes below `SMALLEST`, and the opposite edges stay put.
 */
export function resizeRect(
  start: Rect,
  handle: Handle,
  dx: number,
  dy: number,
  keepRatio: boolean,
): Rect {
  const west = handle.includes('w');
  const east = handle.includes('e');
  const north = handle.includes('n');
  const south = handle.includes('s');
  let w = start.w + (east ? dx : west ? -dx : 0);
  let h = start.h + (south ? dy : north ? -dy : 0);
  if (keepRatio && (east || west) && (north || south) && start.w > 0 && start.h > 0) {
    const ratio = start.w / start.h;
    if (Math.abs(w / start.w) >= Math.abs(h / start.h)) h = w / ratio;
    else w = h * ratio;
  }
  w = Math.max(SMALLEST, w);
  h = Math.max(SMALLEST, h);
  return {
    x: west ? start.x + start.w - w : start.x,
    y: north ? start.y + start.h - h : start.y,
    w,
    h,
  };
}

export type AlignTo = 'left' | 'center' | 'right' | 'top' | 'middle' | 'bottom';

/**
 * Moves for aligning items: to the edges or centre of their bounds when there are several, else to
 * `area` (the page's content area).
 */
export function alignChanges(
  rects: ReadonlyMap<string, Rect>,
  how: AlignTo,
  area: Rect,
): Map<string, Change> {
  const all = [...rects.values()];
  const to = all.length > 1 ? (boundsOf(all) as Rect) : area;
  const changes = new Map<string, Change>();
  for (const [id, r] of rects) {
    const dx =
      how === 'left'
        ? to.x - r.x
        : how === 'center'
          ? to.x + to.w / 2 - (r.x + r.w / 2)
          : how === 'right'
            ? to.x + to.w - (r.x + r.w)
            : 0;
    const dy =
      how === 'top'
        ? to.y - r.y
        : how === 'middle'
          ? to.y + to.h / 2 - (r.y + r.h / 2)
          : how === 'bottom'
            ? to.y + to.h - (r.y + r.h)
            : 0;
    if (dx || dy) changes.set(id, { dx, dy });
  }
  return changes;
}

/**
 * Moves for spacing three or more items evenly along an axis: the outermost stay, the gaps between
 * neighbours become equal.
 */
export function distributeChanges(
  rects: ReadonlyMap<string, Rect>,
  axis: 'x' | 'y',
): Map<string, Change> {
  const changes = new Map<string, Change>();
  if (rects.size < 3) return changes;
  const pos = (r: Rect) => (axis === 'x' ? r.x : r.y);
  const size = (r: Rect) => (axis === 'x' ? r.w : r.h);
  const sorted = [...rects].sort((a, b) => pos(a[1]) - pos(b[1]) || a[0].localeCompare(b[0]));
  const first = sorted[0]?.[1] as Rect;
  const last = sorted.at(-1)?.[1] as Rect;
  const span = pos(last) + size(last) - pos(first);
  const used = sorted.reduce((sum, [, r]) => sum + size(r), 0);
  const gap = (span - used) / (sorted.length - 1);
  let at = pos(first);
  for (const [id, r] of sorted) {
    const shift = at - pos(r);
    if (Math.abs(shift) > 1e-9)
      changes.set(id, axis === 'x' ? { dx: shift, dy: 0 } : { dx: 0, dy: shift });
    at += size(r) + gap;
  }
  return changes;
}

const round = (value: number) => Math.round(value * 100) / 100;

/** The frame of a block standing on a canvas. */
export function frameOf(template: TemplateDocument, tree: Tree, id: string): Frame | undefined {
  const place = tree.places.get(id);
  if (place?.canvas === undefined || place.index === undefined) return undefined;
  const canvas = blockOf(template, place.canvas) as { children?: { frame: Frame }[] } | undefined;
  return canvas?.children?.[place.index]?.frame;
}

/** Applies frame changes to canvas items, all as one template change. */
export function changeFrames(
  template: TemplateDocument,
  tree: Tree,
  changes: ReadonlyMap<string, Change>,
): TemplateDocument {
  let next = template;
  for (const [id, change] of changes) {
    const place = tree.places.get(id);
    const frame = frameOf(template, tree, id);
    if (!frame || place?.canvas === undefined || place.index === undefined) continue;
    next = moveBlock(next, {
      id,
      to: { parent: { block: place.canvas }, index: place.index },
      frame: {
        ...frame,
        x: round(frame.x + change.dx),
        y: round(frame.y + change.dy),
        w: round(Math.max(SMALLEST, frame.w + (change.dw ?? 0))),
        h: round(Math.max(SMALLEST, frame.h + (change.dh ?? 0))),
      },
    });
  }
  return next;
}
