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

export function buildIndex(layout: Layout | null): TextIndex {
  if (!layout) return EMPTY_INDEX;
  const index: TextIndex = { lines: [], blocks: [], byBlock: new Map(), pages: new Map() };
  layout.pages.forEach((page, number) => {
    index.pages.set(number, page.texts);
    for (const text of page.texts) {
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
  y: number;
  height: number;
}

export function caretBox(index: TextIndex, block: string, offset: number): CaretBox | undefined {
  const line = lineAt(index, block, offset);
  if (!line) return undefined;
  const at = Math.max(0, Math.min(offset - line.start, line.xs.length - 1));
  return { page: line.page, x: line.xs[at] ?? 0, y: line.y, height: line.height };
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
  for (const line of index.lines) {
    const order = index.blocks.indexOf(line.block);
    if (order < first || order > last) continue;
    const start = order === first ? Math.max(line.start, from.offset) : line.start;
    const end = order === last ? Math.min(line.end, to.offset) : line.end;
    if (start > end || (start === end && !(order < last && end === line.end))) continue;
    const x1 = line.xs[start - line.start] ?? 0;
    // A selection that runs past a line's end shows a little of the gap, as word processors do.
    const pastEnd = end === line.end && (order < last || to.offset > line.end);
    const x2 = (line.xs[end - line.start] ?? x1) + (pastEnd ? 4 : 0);
    const list = rects.get(line.page) ?? [];
    list.push({ x: Math.min(x1, x2), y: line.y, width: Math.abs(x2 - x1), height: line.height });
    rects.set(line.page, list);
  }
  return rects;
}
