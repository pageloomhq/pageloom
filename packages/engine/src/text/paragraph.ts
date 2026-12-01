// A paragraph is itemized and shaped once. Lines are cut from it where Unicode allows a break, and
// a piece is shaped again only where cutting it out would change its shapes. Mixed styles,
// justification and tab stops are later parts of item 1.2.
import type { GlyphRun, Paint } from '@pageloom/display-list';
import { type Direction, trailingStart, visualOrder } from './bidi';
import { breakPoints, isNewline } from './break';
import { TextError } from './error';
import { itemize, type TextRun } from './itemize';
import { type Glyph, isUnsafeToBreak, type LoadedFont, placeGlyphs, shapeGlyphs } from './shape';

export interface ParagraphStyle {
  /** Fallback chain, most preferred first. */
  fonts: readonly LoadedFont[];
  size: number;
  direction?: Direction;
  lang?: string;
}

export interface TextLine {
  /** UTF-16 offsets of the line within the paragraph's text. */
  start: number;
  end: number;
  width: number;
  /** The characters it shows. */
  text: string;
}

export interface Paragraph {
  /** Width of the widest part that cannot be broken. */
  minWidth: number;
  /** Width of the widest line when only newlines break it. */
  maxWidth: number;
  /**
   * The height of each line and its baseline from its top: from the first font and those the text
   * is set in, so that lines are even and other text has no part in them.
   */
  metrics(width: number): { lineHeight: number; baseline: number };
  /** The text of the lines at this width. A part wider than it stands alone on a line. */
  lines(width: number): readonly string[];
  /** The lines at this width. */
  spans(width: number): readonly TextLine[];
  /** The glyphs of a line of `spans`, from left to right, with its left end at `x`. */
  place(line: TextLine, options: { x: number; y: number; color: Paint }): GlyphRun[];
}

// Widths cross into Taffy as 32-bit floats, which may come back slightly smaller.
const TOLERANCE = 0.01;
// Sixty-fourths of a point are exact as 32-bit floats.
const roundUp = (width: number) => Math.ceil(width * 64) / 64;

// HarfBuzz looks at up to this far around the text it shapes: five characters, each of at most two
// UTF-16 units.
const REACH = 10;

const SOFT_HYPHEN = '\u00ad';

interface ShapedRun {
  run: TextRun;
  font: LoadedFont;
  glyphs: Glyph[];
}

/** Text between newlines, with each run of spaces made one and none at either end. */
interface Segment {
  text: string;
  /** For each offset in `text`, and its end, the offset in the paragraph's text. */
  origin: number[];
  runs: ShapedRun[];
  /** The width of the glyphs before each offset, as first shaped. */
  before: Float64Array;
  /** Offsets inside a run where it may be cut without changing how either side is shaped. */
  safe: Uint8Array;
  /** Offsets a line may end before, with the trailing space left out. */
  breaks: { next: number; end: number }[];
}

/**
 * The part of a run on a line. Its glyphs from `head` to `tail` are as first shaped; the text on
 * either side of that is shaped again.
 */
interface Cut {
  start: number;
  end: number;
  head: number;
  tail: number;
}

/** The first index for which `test` holds, where it holds for all that follow. */
function firstIndex<T>(items: readonly T[], test: (item: T) => boolean): number {
  let low = 0;
  let high = items.length;
  while (low < high) {
    const middle = (low + high) >> 1;
    if (test(items[middle] as T)) high = middle;
    else low = middle + 1;
  }
  return low;
}

/** The glyphs of the clusters from one offset to another. */
function slice({ run, glyphs }: ShapedRun, from: number, to: number): Glyph[] {
  if (from >= to) return [];
  // Clusters rise from left to right, and fall in text that reads from right to left.
  const [start, end] =
    run.level % 2 === 1
      ? [
          firstIndex(glyphs, (glyph) => glyph.cluster < to),
          firstIndex(glyphs, (glyph) => glyph.cluster < from),
        ]
      : [
          firstIndex(glyphs, (glyph) => glyph.cluster >= from),
          firstIndex(glyphs, (glyph) => glyph.cluster >= to),
        ];
  return glyphs.slice(start, end);
}

/**
 * Shapes the part of a run from one offset to another, seeing nothing outside `low` to `high`.
 * Clusters are offsets in the whole text.
 */
function shapeBetween(
  text: string,
  run: TextRun,
  font: LoadedFont,
  [from, to]: [number, number],
  [low, high]: [number, number],
  lang: string | undefined,
): Glyph[] {
  let first = Math.max(low, from - REACH);
  let last = Math.min(high, to + REACH);
  // Neither end of the window may split a character.
  if (first > low && isLowSurrogate(text.charCodeAt(first))) first--;
  if (last < high && isLowSurrogate(text.charCodeAt(last))) last++;
  const part = { ...run, start: from - first, end: to - first };
  const glyphs = shapeGlyphs(text.slice(first, last), part, font, lang);
  for (const glyph of glyphs) glyph.cluster += first;
  return glyphs;
}

const isLowSurrogate = (code: number) => code >= 0xdc00 && code <= 0xdfff;

/** How much of a run's part on the line from `from` to `to` can be used as first shaped. */
function cut({ text, safe }: Segment, run: TextRun, from: number, to: number): Cut {
  const start = Math.max(run.start, from);
  const end = Math.min(run.end, to);
  // At an end of the run, what lies beyond the line must be out of HarfBuzz's sight.
  const startHolds = start > run.start ? safe[start] === 1 : from === 0 || start - from >= REACH;
  const endHolds = end < run.end ? safe[end] === 1 : to === text.length || to - end >= REACH;
  let head = start;
  if (!startHolds) {
    head++;
    while (head < end && !safe[head]) head++;
  }
  let tail = end;
  if (!endHolds) {
    tail--;
    while (tail > start && !safe[tail]) tail--;
  }
  return { start, end, head, tail };
}

function normalize(text: string, from: number, to: number) {
  let normal = '';
  const origin: number[] = [];
  let space: number | undefined;
  let end = from;
  for (let i = from; i < to; i++) {
    const unit = text[i] as string;
    if (unit === ' ') {
      if (normal) space ??= i;
      continue;
    }
    if (space !== undefined) {
      normal += ' ';
      origin.push(space);
      space = undefined;
    }
    normal += unit;
    origin.push(i);
    end = i + 1;
  }
  origin.push(end);
  return { text: normal, origin };
}

/**
 * The parts of the text that newlines separate, without the newlines. Each is a paragraph of its
 * own for direction too, although Unicode lets one continue past a line separator.
 */
function split(text: string): [from: number, to: number][] {
  const parts: [number, number][] = [];
  let from = 0;
  for (const { at, forced } of breakPoints(text)) {
    if (!forced) continue;
    let to = at;
    while (to > from && isNewline(text.charCodeAt(to - 1))) to--;
    parts.push([from, to]);
    from = at;
  }
  parts.push([from, text.length]);
  return parts;
}

export function createParagraph(
  text: string,
  { fonts, size, direction = 'ltr', lang }: ParagraphStyle,
): Paragraph {
  const byId = new Map(fonts.map((font) => [font.id, font]));
  if (byId.size !== fonts.length) throw new TextError('two fonts have the same ID');
  const scaled = (font: LoadedFont, units: number) => (units * size) / font.unitsPerEm;
  const base = direction === 'rtl' ? 1 : 0;

  const shapeSegment = ([from, to]: [number, number]): Segment => {
    const { text: normal, origin } = normalize(text, from, to);
    const before = new Float64Array(normal.length + 1);
    const safe = new Uint8Array(normal.length + 1);
    const runs = itemize(normal, fonts, direction).map((run): ShapedRun => {
      const font = byId.get(run.fontId) as LoadedFont;
      const whole: [number, number] = [0, normal.length];
      const glyphs = shapeBetween(normal, run, font, [run.start, run.end], whole, lang);
      for (const glyph of glyphs) {
        const after = glyph.cluster + 1;
        before[after] = (before[after] as number) + scaled(font, glyph.xAdvance);
        if (!isUnsafeToBreak(glyph)) safe[glyph.cluster] = 1;
      }
      return { run, font, glyphs };
    });
    for (let i = 1; i <= normal.length; i++) {
      before[i] = (before[i] as number) + (before[i - 1] as number);
    }
    // A soft hyphen may only break once a hyphen can be drawn there.
    const breaks = breakPoints(normal)
      .filter(({ at }) => at === normal.length || normal[at - 1] !== SOFT_HYPHEN)
      .map(({ at }) => ({ next: at, end: normal[at - 1] === ' ' ? at - 1 : at }));
    return { text: normal, origin, runs, before, safe, breaks };
  };
  const empty = text.split(' ').every((part) => part === '');
  const segments = empty ? [] : split(text).map(shapeSegment);

  /** The runs between two offsets, by their places in the list. */
  const within = ({ runs }: Segment, from: number, to: number): [number, number] => [
    firstIndex(runs, ({ run }) => run.end > from),
    firstIndex(runs, ({ run }) => run.start >= to),
  ];

  const reshape = (
    segment: Segment,
    { run, font }: ShapedRun,
    part: [number, number],
    line: [number, number],
  ) => shapeBetween(segment.text, run, font, part, line, lang);

  /** The width of a line: as first shaped, corrected for what is shaped again near its ends. */
  const widthOf = (segment: Segment, from: number, to: number): number => {
    const { before, runs } = segment;
    const between = (a: number, b: number) => (before[b] as number) - (before[a] as number);
    let width = between(from, to);
    const [first, last] = within(segment, from, to);
    for (let i = first; i < last; i++) {
      const shaped = runs[i] as ShapedRun;
      // Runs out of reach of both ends are as first shaped.
      if (shaped.run.start - from > REACH && to - shaped.run.end > REACH) {
        i = Math.max(i, within(segment, to - REACH - 1, to)[0] - 1);
        continue;
      }
      const { start, end, head, tail } = cut(segment, shaped.run, from, to);
      const again: [number, number][] =
        head > tail
          ? [[start, end]]
          : [
              [start, head],
              [tail, end],
            ];
      for (const [a, b] of again) {
        if (a >= b) continue;
        width -= between(a, b);
        for (const glyph of reshape(segment, shaped, [a, b], [from, to])) {
          width += scaled(shaped.font, glyph.xAdvance);
        }
      }
    }
    return width;
  };

  /** The runs of a line in reading order, each with its glyphs. */
  const pieces = (segment: Segment, from: number, to: number): ShapedRun[] => {
    const trailing = trailingStart(segment.text, from, to);
    return segment.runs.slice(...within(segment, from, to)).flatMap((shaped): ShapedRun[] => {
      const { run, font } = shaped;
      const { start, end, head, tail } = cut(segment, run, from, to);
      const again = (a: number, b: number) =>
        a < b ? reshape(segment, shaped, [a, b], [from, to]) : [];
      let glyphs: Glyph[];
      if (head > tail) {
        glyphs = again(start, end);
      } else {
        const parts = [again(start, head), slice(shaped, head, tail), again(tail, end)];
        glyphs = (run.level % 2 === 1 ? parts.reverse() : parts).flat();
      }
      if (end <= trailing || run.level === base) {
        return [{ run: { ...run, start, end }, font, glyphs }];
      }
      // Rule L1: what trails the line takes the paragraph's direction.
      const middle = Math.max(start, trailing);
      const moved = { ...run, start: middle, end, level: base };
      const last = {
        run: moved,
        font,
        glyphs: shapeBetween(segment.text, moved, font, [middle, end], [from, to], lang),
      };
      if (middle === start) return [last];
      const kept = glyphs.filter((glyph) => glyph.cluster < middle);
      return [{ run: { ...run, start, end: middle }, font, glyphs: kept }, last];
    });
  };

  // Where each line of `spans` came from, to place it.
  const sources = new WeakMap<TextLine, { segment: Segment; from: number; to: number }>();
  const cache = new Map<number, TextLine[]>();
  function spans(width: number): TextLine[] {
    let result = cache.get(width);
    if (result) return result;
    const found: TextLine[] = [];
    for (const segment of segments) {
      const add = (from: number, to: number) => {
        const { origin } = segment;
        const line = {
          start: origin[from] as number,
          end: origin[to] as number,
          width: widthOf(segment, from, to),
          text: segment.text.slice(from, to),
        };
        sources.set(line, { segment, from, to });
        found.push(line);
      };
      let start = 0;
      let last: Segment['breaks'][number] | undefined;
      for (const next of segment.breaks) {
        if (last && widthOf(segment, start, next.end) > width + TOLERANCE) {
          add(start, last.end);
          start = last.next;
        }
        last = next;
      }
      add(start, last?.end ?? 0);
    }
    result = found;
    cache.set(width, result);
    return result;
  }

  const used = new Set(segments.flatMap(({ runs }) => runs.map(({ font }) => font.id)));
  const measured = fonts.filter((font, i) => i === 0 || used.has(font.id));
  const highest = (value: 'ascender' | 'descender') =>
    Math.max(0, ...measured.map((font) => scaled(font, font[value])));
  const baseline = highest('ascender');
  const metrics = { lineHeight: baseline + highest('descender'), baseline };

  const widest = (widths: (segment: Segment) => number[]) =>
    roundUp(segments.reduce((most, segment) => Math.max(most, ...widths(segment)), 0));

  return {
    minWidth: widest((segment) => {
      let start = 0;
      return segment.breaks.map(({ next, end }) => {
        const width = widthOf(segment, start, end);
        start = next;
        return width;
      });
    }),
    maxWidth: widest((segment) => [widthOf(segment, 0, segment.text.length)]),
    metrics: () => metrics,
    lines: (width) => spans(width).map((line) => line.text),
    spans,
    place(line, { x, y, color }) {
      const source = sources.get(line);
      if (!source) throw new TextError('the line is not one of this paragraph');
      const { segment, from, to } = source;
      let pen = x;
      const ordered = pieces(segment, from, to).map((piece) => ({
        ...piece,
        level: piece.run.level,
      }));
      return visualOrder(ordered).map((piece) => {
        const placed = placeGlyphs(piece.glyphs, segment.text, piece.run, piece.font, {
          size,
          x: pen,
          y,
          color,
          ...(lang !== undefined && { lang }),
        });
        pen += placed.width;
        return placed.glyphs;
      });
    },
  };
}
