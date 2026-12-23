// Where text stands on the pages, for the caret, selection and hits (docs/specs/rich-text-editor.md,
// section 6). Built from the engine worker's lines; positions are display offsets in a block's shown text.
import type { Layout } from '../engine/client';
import type { PageText, TextLine } from '../engine/protocol';

export interface IndexedLine extends TextLine {
  page: number;
  block: string;
}

export interface TextIndex {
  /** Every editable line in reading order. */
  lines: IndexedLine[];
  /** Editable blocks in reading order. */
  blocks: string[];
  byBlock: Map<string, IndexedLine[]>;
  pages: Map<number, PageText[]>;
}

export const EMPTY_INDEX: TextIndex = {
  lines: [],
  blocks: [],
  byBlock: new Map(),
  pages: new Map(),
};

/**
 * The text of a layout the editor may place the caret in. `keep` leaves text out: headers and footers
 * while the body is edited, and the reverse.
 */
export function buildIndex(
  layout: Layout | null,
  keep: (block: string, page: number) => boolean = () => true,
): TextIndex {
  if (!layout) return EMPTY_INDEX;
  const index: TextIndex = { lines: [], blocks: [], byBlock: new Map(), pages: new Map() };
  layout.pages.forEach((page, number) => {
    const texts = page.texts.filter((text) => keep(text.id, number));
    index.pages.set(number, texts);
    for (const text of texts) {
      let list = index.byBlock.get(text.id);
      if (!list) {
        list = [];
        index.byBlock.set(text.id, list);
        index.blocks.push(text.id);
      }
      for (const line of text.lines) {
        const indexed = { ...line, page: number, block: text.id };
        list.push(indexed);
        index.lines.push(indexed);
      }
    }
  });
  return index;
}

/** The line a display offset is drawn on: the one it starts, or for a block's end, its last. */
export function lineAt(index: TextIndex, block: string, offset: number): IndexedLine | undefined {
  const lines = index.byBlock.get(block);
  if (!lines || lines.length === 0) return undefined;
  return (
    lines.find((line) => offset >= line.start && offset < line.end) ??
    [...lines].reverse().find((line) => offset >= line.start && offset <= line.end) ??
    (offset <= (lines[0]?.start ?? 0) ? lines[0] : lines.at(-1))
  );
}

export interface CaretBox {
  page: number;
  x: number;
  /** Top and height of the text there, not of the line: line spacing makes no taller caret. */
  y: number;
  height: number;
  /** Where the text changes direction: the second place, at the end of the text before. */
  alt?: number;
}

/** The second caret place of a line offset (index from the line's start), if it has one. */
const altAt = (line: TextLine, at: number): number | undefined => {
  const alt = line.alt;
  if (!alt) return undefined;
  for (let i = 0; i < alt.length; i += 2) if (alt[i] === at) return alt[i + 1];
  return undefined;
};

/** How far text reaches above and below its baseline, for a type size of 1 (Noto Sans). */
const ABOVE = 1.069;
const BELOW = 0.293;

export function caretBox(index: TextIndex, block: string, offset: number): CaretBox | undefined {
  const line = lineAt(index, block, offset);
  if (!line) return undefined;
  const at = Math.max(0, Math.min(offset - line.start, line.xs.length - 1));
  const alt = altAt(line, at);
  const top = line.size ? Math.max(0, line.baseline - line.size * ABOVE) : 0;
  const bottom = line.size ? Math.min(line.height, line.baseline + line.size * BELOW) : line.height;
  return {
    page: line.page,
    x: line.xs[at] ?? 0,
    y: line.y + top,
    height: bottom - top,
    ...(alt !== undefined && { alt }),
  };
}

/** A line whose text starts at its right: its base direction is right to left. */
export const readsRightToLeft = (line: TextLine) =>
  (line.xs[0] ?? 0) > (line.xs[line.xs.length - 1] ?? 0);

/**
 * The next caret place to the left (-1) or right (1) of a display offset on a line with right-to-left
 * text, as drawn (spec section 6: arrows move visually). `fromX` picks between the two places of an
 * offset where the direction changes; `allowed` keeps the caret at grapheme-cluster edges. Null at the
 * line's visual edge.
 */
export function visualStep(
  line: TextLine,
  offset: number,
  direction: -1 | 1,
  allowed: (offset: number) => boolean,
  fromX?: number,
): { offset: number; x: number } | null {
  const places: { offset: number; x: number }[] = [];
  line.xs.forEach((x, i) => {
    if (allowed(line.start + i)) places.push({ offset: line.start + i, x });
  });
  for (let i = 0; i < (line.alt?.length ?? 0); i += 2) {
    const at = line.start + (line.alt?.[i] ?? 0);
    if (allowed(at)) places.push({ offset: at, x: line.alt?.[i + 1] ?? 0 });
  }
  places.sort((a, b) => a.x - b.x || a.offset - b.offset);
  const mine = places
    .map((place, i) => ({ place, i }))
    .filter(({ place }) => place.offset === offset);
  if (mine.length === 0) return null;
  const goal = fromX ?? line.xs[offset - line.start] ?? 0;
  const here = mine.reduce((a, b) =>
    Math.abs(b.place.x - goal) < Math.abs(a.place.x - goal) ? b : a,
  ).i;
  // A place at the same x (the end of one run is the start of the next) would not move the caret.
  const x = places[here]?.x ?? goal;
  for (let i = here + direction; i >= 0 && i < places.length; i += direction) {
    const place = places[i];
    if (place && place.offset !== offset && Math.abs(place.x - x) > 0.5) return place;
  }
  return null;
}

/** The offset on a line nearest to an x. */
export function nearestOnLine(line: TextLine, x: number): number {
  let best = 0;
  let distance = Number.POSITIVE_INFINITY;
  line.xs.forEach((value, i) => {
    const d = Math.abs(value - x);
    if (d < distance) {
      distance = d;
      best = i;
    }
  });
  return line.start + best;
}

/** The text position under a point of a page, if the point is on or between the lines of a block. */
export function hitText(
  index: TextIndex,
  page: number,
  x: number,
  y: number,
): { block: string; offset: number } | null {
  const texts = index.pages.get(page) ?? [];
  const inside = texts.filter(
    (text) =>
      x >= text.x - 2 && x <= text.x + text.width + 2 && y >= text.y && y <= text.y + text.height,
  );
  const text = inside.at(-1);
  if (!text || text.lines.length === 0) return null;
  const line =
    text.lines.find((l) => y >= l.y && y < l.y + l.height) ??
    text.lines.reduce((a, b) =>
      Math.abs(b.y + b.height / 2 - y) < Math.abs(a.y + a.height / 2 - y) ? b : a,
    );
  return { block: text.id, offset: nearestOnLine(line, x) };
}

/**
 * The text position nearest to a point that is on no text: beside a line, between paragraphs or below
 * the last one, as in word processors. The lines at the point's height come first. Null on a page
 * with no text to edit.
 */
export function nearestText(
  index: TextIndex,
  page: number,
  x: number,
  y: number,
): { block: string; offset: number } | null {
  const away = (value: number, from: number, size: number) =>
    Math.max(from - value, value - (from + size), 0);
  let best: { block: string; line: TextLine; dy: number; dx: number } | null = null;
  for (const text of index.pages.get(page) ?? []) {
    const dx = away(x, text.x, text.width);
    for (const line of text.lines) {
      const dy = away(y, line.y, line.height);
      if (!best || dy < best.dy || (dy === best.dy && dx < best.dx))
        best = { block: text.id, line, dy, dx };
    }
  }
  return best && { block: best.block, offset: nearestOnLine(best.line, x) };
}

/** The position one line up or down, keeping `goalX`; null at the first or last line. */
export function verticalMove(
  index: TextIndex,
  block: string,
  offset: number,
  direction: -1 | 1,
  goalX: number,
): { block: string; offset: number } | null {
  const line = lineAt(index, block, offset);
  if (!line) return null;
  const at = index.lines.indexOf(line);
  const next = index.lines[at + direction];
  if (!next) return null;
  return { block: next.block, offset: nearestOnLine(next, goalX) };
}

/** The rectangles a selection covers, per page. Offsets are display offsets, `from` before `to`. */
export function selectionRects(
  index: TextIndex,
  from: { block: string; offset: number },
  to: { block: string; offset: number },
): Map<number, { x: number; y: number; width: number; height: number }[]> {
  const rects = new Map<number, { x: number; y: number; width: number; height: number }[]>();
  const first = index.blocks.indexOf(from.block);
  const last = index.blocks.indexOf(to.block);
  if (first < 0 || last < 0) return rects;
  // Only the selected blocks' lines are read: long documents have thousands.
  const lines = index.blocks
    .slice(first, last + 1)
    .flatMap((block, i) =>
      (index.byBlock.get(block) ?? []).map((line) => ({ line, order: first + i })),
    );
  for (const { line, order } of lines) {
    const start = order === first ? Math.max(line.start, from.offset) : line.start;
    const end = order === last ? Math.min(line.end, to.offset) : line.end;
    if (start > end || (start === end && !(order < last && end === line.end))) continue;
    const list = rects.get(line.page) ?? [];
    rects.set(line.page, list);
    if (line.spans) {
      // A line with right-to-left text: each character where it is drawn, neighbours joined.
      const parts: [number, number][] = [];
      for (let at = start; at < end; at += 1) {
        const i = at - line.start;
        parts.push([line.spans[i * 2] ?? 0, line.spans[i * 2 + 1] ?? 0]);
      }
      parts.sort((a, b) => a[0] - b[0]);
      let open: { x: number; y: number; width: number; height: number } | undefined;
      for (const [left, right] of parts) {
        if (open && left <= open.x + open.width + 0.5) {
          open.width = Math.max(open.width, right - open.x);
        } else {
          open = { x: left, y: line.y, width: right - left, height: line.height };
          list.push(open);
        }
      }
      continue;
    }
    const x1 = line.xs[start - line.start] ?? 0;
    // A selection that runs past a line's end shows a little of the gap, as word processors do.
    const pastEnd = end === line.end && (order < last || to.offset > line.end);
    const x2 = (line.xs[end - line.start] ?? x1) + (pastEnd ? 4 : 0);
    list.push({ x: Math.min(x1, x2), y: line.y, width: Math.abs(x2 - x1), height: line.height });
  }
  return rects;
}
