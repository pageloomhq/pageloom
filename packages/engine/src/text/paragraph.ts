// A paragraph is itemized and shaped once. Lines are cut from it where Unicode allows a break, and
// a piece is shaped again only where cutting it out would change its shapes. Text is shaped apart
// only where font, size or language change: colour is applied to the glyphs afterwards.
// Justification and tab stops are later parts of item 1.2.
import type { GlyphRun, Paint } from '@pageloom/display-list';
import { type Direction, trailingStart, visualOrder } from './bidi';
import { breakPoints, isNewline } from './break';
import { TextError } from './error';
import { itemize, type TextRun } from './itemize';
import { isIgnorable } from './script';
import { type Glyph, isUnsafeToBreak, type LoadedFont, placeGlyphs, shapeGlyphs } from './shape';

export interface ParagraphStyle {
  /** Fallback chain, most preferred first. */
  fonts: readonly LoadedFont[];
  size: number;
  direction?: Direction;
  lang?: string;
  /**
   * Parts of the text with their own settings, in order, each from the end of the one before. The
   * settings above are those of the paragraph: its first font counts for the height of every line.
   */
  spans?: readonly ParagraphSpan[];
}

export interface ParagraphSpan {
  /** The UTF-16 offset in the paragraph's text that the part ends before. */
  end: number;
  fonts: readonly LoadedFont[];
  size: number;
  lang?: string;
  /** By default the colour the line is placed in. */
  color?: Paint;
}

export interface TextLine {
  /** UTF-16 offsets of the line within the paragraph's text. */
  start: number;
  end: number;
  width: number;
  /** The top of the line from that of the first, its height, and its baseline from its top. */
  y: number;
  height: number;
  baseline: number;
  /** The characters it shows. */
  text: string;
}

export interface Paragraph {
  /** Width of the widest part that cannot be broken. */
  minWidth: number;
  /** Width of the widest line when only newlines break it. */
  maxWidth: number;
  /** The height of all the lines at this width. */
  height(width: number): number;
  /** The text of the lines at this width. A part wider than it stands alone on a line. */
  lines(width: number): readonly string[];
  /** The lines at this width. */
  spans(width: number): readonly TextLine[];
  /**
   * The glyphs of a line of `spans`, from left to right, with its left end at `x`. Text without a
   * colour of its own takes `color`.
   */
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

/** The settings besides the font that decide how text is shaped. */
interface Shaping {
  size: number;
  lang: string | undefined;
}

interface ShapedRun extends Shaping {
  run: TextRun;
  font: LoadedFont;
  glyphs: Glyph[];
}

/** Text between newlines, with each run of spaces made one and none at either end. */
interface Segment {
  text: string;
  /** For each offset in `text`, and its end, the offset in the paragraph's text. */
  origin: number[];
  /** The place in the paragraph's text where the segment starts, even if nothing is left of it. */
  from: number;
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

/** The glyphs with their clusters in the opposite order. Those of one cluster keep theirs. */
function turned(glyphs: readonly Glyph[]): Glyph[] {
  const result: Glyph[] = [];
  let end = glyphs.length;
  for (let i = end - 1; i >= 0; i--) {
    if (i > 0 && glyphs[i - 1]?.cluster === glyphs[i]?.cluster) continue;
    result.push(...glyphs.slice(i, end));
    end = i;
  }
  return result;
}

/**
 * Rule L1: what trails a line takes the paragraph's direction. Splits a run's part on the line
 * there. Its glyphs stay as shaped, so that the line stays as wide as measured.
 */
function resetTrailing(
  text: string,
  piece: ShapedRun,
  trailing: number,
  level: number,
): ShapedRun[] {
  const { run, glyphs } = piece;
  if (run.end <= trailing || run.level === level) return [piece];
  const since = Math.max(run.start, trailing);
  // Moving invisible characters alone would show nothing.
  const rest = Array.from(text.slice(since, run.end));
  if (rest.every((char) => isIgnorable(char.codePointAt(0) as number))) return [piece];
  // A cluster is not parted, so this may be after the first trailing character.
  let middle = run.end;
  for (const { cluster } of glyphs) if (cluster >= since) middle = Math.min(middle, cluster);
  if (middle === run.end) return [piece];
  const trail = glyphs.filter((glyph) => glyph.cluster >= middle);
  const moved = {
    ...piece,
    run: { ...run, start: middle, level },
    glyphs: run.level % 2 === level % 2 ? trail : turned(trail),
  };
  if (middle === run.start) return [moved];
  const kept = glyphs.filter((glyph) => glyph.cluster < middle);
  return [{ ...piece, run: { ...run, end: middle }, glyphs: kept }, moved];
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
  { fonts, size, direction = 'ltr', lang, spans: parts }: ParagraphStyle,
): Paragraph {
  const whole = { end: text.length, fonts, size, ...(lang !== undefined && { lang }) };
  const styles: readonly ParagraphSpan[] = parts?.length ? parts : [whole];
  if ((styles.at(-1)?.end as number) < text.length) {
    throw new TextError('the styles end before the text does');
  }
  for (const chain of [fonts, ...styles.map((style) => style.fonts)]) {
    if (new Set(chain.map((font) => font.id)).size !== chain.length) {
      throw new TextError('two fonts have the same ID');
    }
  }
  const styleAt = (offset: number) =>
    Math.min(
      firstIndex(styles, ({ end }) => end > offset),
      styles.length - 1,
    );
  // One number for all styles that shape text alike, and the settings it stands for.
  const numbers = new Map<string, number>();
  const shapings: Shaping[] = [];
  const shaping = styles.map(({ size, lang }) => {
    const key = JSON.stringify([size, lang]);
    const number = numbers.get(key) ?? shapings.push({ size, lang }) - 1;
    numbers.set(key, number);
    return number;
  });
  const byId = new Map(
    styles.flatMap((style) => style.fonts).map((font) => [font.id, font] as const),
  );
  const scaled = ({ font, size }: ShapedRun, units: number) => (units * size) / font.unitsPerEm;
  const base = direction === 'rtl' ? 1 : 0;

  const shapeSegment = ([from, to]: [number, number]): Segment => {
    const { text: normal, origin } = normalize(text, from, to);
    const before = new Float64Array(normal.length + 1);
    const safe = new Uint8Array(normal.length + 1);
    const styled = (offset: number) => {
      const index = styleAt(origin[offset] as number);
      return { fonts: (styles[index] as ParagraphSpan).fonts, style: shaping[index] as number };
    };
    const runs = itemize(normal, styled, direction).map((run): ShapedRun => {
      // Not those at `run.start`, which may be an invisible character before the first letter.
      const { size, lang } = shapings[run.style as number] as Shaping;
      const font = byId.get(run.fontId) as LoadedFont;
      const all: [number, number] = [0, normal.length];
      const glyphs = shapeBetween(normal, run, font, [run.start, run.end], all, lang);
      const shaped = { run, font, size, lang, glyphs };
      for (const glyph of glyphs) {
        const after = glyph.cluster + 1;
        before[after] = (before[after] as number) + scaled(shaped, glyph.xAdvance);
        if (!isUnsafeToBreak(glyph)) safe[glyph.cluster] = 1;
      }
      return shaped;
    });
    for (let i = 1; i <= normal.length; i++) {
      before[i] = (before[i] as number) + (before[i - 1] as number);
    }
    // A soft hyphen may only break once a hyphen can be drawn there.
    const breaks = breakPoints(normal)
      .filter(({ at }) => at === normal.length || normal[at - 1] !== SOFT_HYPHEN)
      .map(({ at }) => ({ next: at, end: normal[at - 1] === ' ' ? at - 1 : at }));
    return { text: normal, origin, from, runs, before, safe, breaks };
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
    { run, font, lang }: ShapedRun,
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
          width += scaled(shaped, glyph.xAdvance);
        }
      }
    }
    return width;
  };

  /** The runs of a line in reading order, each with its glyphs. */
  const pieces = (segment: Segment, from: number, to: number): ShapedRun[] => {
    const trailing = trailingStart(segment.text, from, to);
    return segment.runs.slice(...within(segment, from, to)).flatMap((shaped): ShapedRun[] => {
      const { run } = shaped;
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
      const piece = { ...shaped, run: { ...run, start, end }, glyphs };
      return resetTrailing(segment.text, piece, trailing, base);
    });
  };

  const paints = styles.map(({ color }) => color && JSON.stringify(color));

  /** The style of a cluster: that of its first visible character. */
  const clusterStyle = ({ text, origin }: Segment, from: number, to: number) => {
    let at = from;
    while (at < to) {
      const code = text.codePointAt(at) as number;
      const next = at + (code > 0xffff ? 2 : 1);
      if (next >= to || !isIgnorable(code)) break;
      at = next;
    }
    return styleAt(origin[at] as number);
  };

  /**
   * A piece cut where the colour changes between two clusters, from left to right. Its glyphs stay
   * as they were shaped.
   */
  const coloured = (segment: Segment, piece: ShapedRun) => {
    const { run, glyphs } = piece;
    const rtl = run.level % 2 === 1;
    // The clusters in reading order, with the offset each one's text starts at.
    const reading = rtl ? [...glyphs].reverse() : glyphs;
    const groups: { style: number; start: number; glyphs: Glyph[] }[] = [];
    let cluster = -1;
    for (const [i, glyph] of reading.entries()) {
      if (glyph.cluster !== cluster) {
        cluster = glyph.cluster;
        let next = i + 1;
        while (reading[next]?.cluster === cluster) next++;
        const start = groups.length === 0 ? run.start : cluster;
        const style = clusterStyle(segment, start, reading[next]?.cluster ?? run.end);
        const last = groups.at(-1);
        if (!last || paints[last.style] !== paints[style]) {
          groups.push({ style, start, glyphs: [] });
        }
      }
      groups.at(-1)?.glyphs.push(glyph);
    }
    if (groups.length === 0) {
      groups.push({
        style: styleAt(segment.origin[run.start] as number),
        start: run.start,
        glyphs,
      });
    }
    const parts = groups.map((group, i) => ({
      ...piece,
      run: { ...run, start: group.start, end: groups[i + 1]?.start ?? run.end },
      glyphs: rtl ? group.glyphs.reverse() : group.glyphs,
      color: (styles[group.style] as ParagraphSpan).color,
    }));
    return rtl ? parts.reverse() : parts;
  };

  /** The largest size on a line, or for an empty one that of the place where it is. */
  const lineSize = (segment: Segment, from: number, to: number) => {
    const { runs } = segment;
    const [first, last] = within(segment, from, to);
    let largest = 0;
    for (let i = first; i < last; i++) largest = Math.max(largest, (runs[i] as ShapedRun).size);
    return largest || (styles[styleAt(segment.from)] as ParagraphSpan).size;
  };

  // The height of every line for each point of its size, from the first font and those the text is
  // set in, so that other text has no part in it.
  const used = (segments: readonly Segment[]) => {
    const found = new Set(fonts.slice(0, 1));
    for (const { runs } of segments) for (const { font } of runs) found.add(font);
    return [...found];
  };

  // Where each line of `spans` came from, to place it.
  const sources = new WeakMap<TextLine, { segment: Segment; from: number; to: number }>();
  const cache = new Map<number, TextLine[]>();
  function spans(width: number): TextLine[] {
    let result = cache.get(width);
    if (result) return result;
    const found: TextLine[] = [];
    let y = 0;
    for (const segment of segments) {
      const add = (from: number, to: number) => {
        const { origin } = segment;
        const size = lineSize(segment, from, to);
        const line = {
          start: origin[from] as number,
          end: origin[to] as number,
          width: widthOf(segment, from, to),
          y,
          height: (ascent + descent) * size,
          baseline: ascent * size,
          text: segment.text.slice(from, to),
        };
        y += line.height;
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

  const measured = used(segments);
  const highest = (value: 'ascender' | 'descender') =>
    Math.max(0, ...measured.map((font) => font[value] / font.unitsPerEm));
  const ascent = highest('ascender');
  const descent = highest('descender');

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
    height: (width) => {
      const last = spans(width).at(-1);
      return last ? last.y + last.height : 0;
    },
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
      return visualOrder(ordered)
        .flatMap((piece) => coloured(segment, piece))
        .map((piece) => {
          const placed = placeGlyphs(piece.glyphs, segment.text, piece.run, piece.font, {
            size: piece.size,
            x: pen,
            y,
            color: piece.color ?? color,
            ...(piece.lang !== undefined && { lang: piece.lang }),
          });
          pen += placed.width;
          return placed.glyphs;
        });
    },
  };
}
