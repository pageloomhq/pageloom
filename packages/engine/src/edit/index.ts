// Hit testing and caret geometry for the editor, from a laid-out document (rich-text-editor spec, E0).
// Everything here reads layout; nothing changes it or the display list.
import type { LayoutBox, LineBox, Page } from '../contracts';
import { lineSlices, lineStops, type Slice, type Stop } from './stops';

export { lineSlices, lineStops, type Slice, type Stop };

/**
 * A place in the text of a box: the box's ID (its block's, or the block's with a suffix for boxes the
 * engine makes, such as a table cell) and a UTF-16 offset in the box's text. The commands layer converts
 * these to and from positions that count grapheme clusters in the model.
 */
export interface TextPosition {
  boxId: string;
  offset: number;
}

export type Region = 'body' | 'header' | 'footer';

/** What a point on a page is over. */
export interface Hit extends TextPosition {
  page: number;
  region: Region;
  /** The line within the box, from 0, counting all its lines whatever page they are on. */
  line: number;
  /** The block and path the box came from. */
  source: { blockId: string; path: string };
}

/** A caret, in points from the top-left of the page. */
export interface CaretRect {
  page: number;
  x: number;
  y: number;
  height: number;
  /** Which way the text next to the caret reads. */
  direction: 'ltr' | 'rtl';
}

/** One rectangle of a selection, in points from the top-left of the page. */
export interface SelectionRect {
  page: number;
  x: number;
  y: number;
  width: number;
  height: number;
}

interface LineRef {
  /** Order in the document, from 0. */
  order: number;
  page: number;
  region: Region;
  box: LayoutBox;
  index: number;
  line: LineBox;
  /** The page position of the box's top-left corner. */
  x: number;
  y: number;
  stops: Stop[];
  slices: Slice[];
}

export interface TextIndex {
  /** The text under a point of a page, or the nearest line's text if the point is between lines. */
  hitTest(page: number, x: number, y: number): Hit | undefined;
  /** Where the caret stands for a position: two places where the text changes direction, otherwise one. */
  caretRects(position: TextPosition): CaretRect[];
  /** The rectangles that a range from one position to another covers, in the order drawn. */
  selectionRects(from: TextPosition, to: TextPosition): SelectionRect[];
}

export function createTextIndex(pages: readonly Page[]): TextIndex {
  const refs: LineRef[] = [];
  const visit = (box: LayoutBox, page: number, region: Region, x: number, y: number) => {
    const at = { x: x + box.x, y: y + box.y };
    for (const [index, line] of (box.lines ?? []).entries()) {
      refs.push({
        order: refs.length,
        page,
        region,
        box,
        index,
        line,
        ...at,
        stops: lineStops(line),
        slices: lineSlices(line),
      });
    }
    for (const child of box.children) visit(child, page, region, at.x, at.y);
  };
  for (const page of pages) {
    // Content, header and footer are each positioned from the page's top-left corner.
    for (const fragment of page.content) visit(fragment.box, page.index, 'body', 0, 0);
    if (page.header) visit(page.header, page.index, 'header', 0, 0);
    if (page.footer) visit(page.footer, page.index, 'footer', 0, 0);
  }
  const byBox = new Map<string, LineRef[]>();
  for (const ref of refs) {
    const list = byBox.get(ref.box.id);
    if (list) list.push(ref);
    else byBox.set(ref.box.id, [ref]);
  }
  for (const list of byBox.values()) list.sort((a, b) => a.order - b.order);

  /** The line that holds an offset, and the stops there: a gap between lines belongs to the line before. */
  const locate = ({ boxId, offset }: TextPosition): LineRef | undefined => {
    const lines = byBox.get(boxId);
    if (!lines) return undefined;
    let found: LineRef | undefined;
    for (const ref of lines) if (ref.line.start <= offset) found = ref;
    return found ?? lines[0];
  };
  const around = (ref: LineRef, offset: number): Stop[] => {
    const exact = ref.stops.filter((stop) => stop.offset === offset);
    if (exact.length > 0) return exact;
    // Inside collapsed spaces, or past the last stop: the nearest stop at or before it, else after.
    const before = ref.stops.filter((stop) => stop.offset <= offset).at(-1);
    const nearest = before ?? ref.stops[0];
    return nearest ? ref.stops.filter((stop) => stop.offset === nearest.offset) : [];
  };

  return {
    hitTest(page, px, py) {
      const here = refs.filter((ref) => ref.page === page);
      if (here.length === 0) return undefined;
      /** How far the point is from a line's box, above or below it; 0 inside. */
      const gapY = (ref: LineRef) => {
        const top = ref.y + ref.line.y;
        return py < top ? top - py : py > top + ref.line.height ? py - top - ref.line.height : 0;
      };
      const gapX = (ref: LineRef) => {
        const left = ref.x;
        const right = ref.x + ref.box.width;
        return px < left ? left - px : px > right ? px - right : 0;
      };
      let best: LineRef | undefined;
      for (const ref of here) {
        if (ref.stops.length === 0) continue;
        if (
          !best ||
          gapY(ref) < gapY(best) ||
          (gapY(ref) === gapY(best) && gapX(ref) < gapX(best))
        ) {
          best = ref;
        }
      }
      if (!best) return undefined;
      const local = px - best.x;
      let stop = best.stops[0] as Stop;
      for (const candidate of best.stops) {
        if (Math.abs(candidate.x - local) < Math.abs(stop.x - local)) stop = candidate;
      }
      return {
        page: best.page,
        region: best.region,
        boxId: best.box.id,
        offset: stop.offset,
        line: best.index,
        source: best.box.source,
      };
    },

    caretRects(position) {
      const ref = locate(position);
      if (!ref) return [];
      return around(ref, position.offset).map((stop) => ({
        page: ref.page,
        x: ref.x + stop.x,
        y: ref.y + ref.line.y,
        height: ref.line.height,
        direction: stop.direction,
      }));
    },

    selectionRects(from, to) {
      const start = locate(from);
      const end = locate(to);
      if (!start || !end) return [];
      // The selection runs from the earlier to the later place in the document.
      const forward =
        start.order !== end.order ? start.order < end.order : from.offset <= to.offset;
      const [first, last] = forward ? [start, end] : [end, start];
      const [a, b] = forward ? [from, to] : [to, from];
      const rects: SelectionRect[] = [];
      // Headers and footers are not between two places of the body.
      for (const ref of refs.slice(first.order, last.order + 1)) {
        if (ref.region !== first.region) continue;
        const inside = ref.slices.filter((slice) => {
          if (ref === first && slice.to <= a.offset) return false;
          if (ref === last && slice.from >= b.offset) return false;
          return slice.to > slice.from;
        });
        // Neighbouring slices join into one rectangle.
        let open: SelectionRect | undefined;
        for (const slice of inside) {
          const x = ref.x + slice.left;
          const width = slice.right - slice.left;
          if (open && Math.abs(open.x + open.width - x) < 1e-3) open.width += width;
          else {
            open = { page: ref.page, x, y: ref.y + ref.line.y, width, height: ref.line.height };
            rects.push(open);
          }
        }
      }
      return rects;
    },
  };
}
