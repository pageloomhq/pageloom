// A paragraph is itemized and shaped once. Lines are cut from it where Unicode allows a break, and
// a piece is shaped again only where cutting it out would change its shapes. Text is shaped apart
// only where font, size, spacing or language change: colour is applied to the glyphs afterwards.
// Letter spacing is part of a glyph's advance from the start, so that measured and placed widths
// agree; justification widens spaces when a line is placed. Tabs part a line into fields, each
// shaped and ordered by itself.
import type { GlyphRun, LinkTarget, Paint } from '@pageloom/display-list';
import type { ColourShape, LeaderLine } from '../contracts/layout';
import { mathRuns } from '../math/draw';
import type { MathBox } from '../math/layout';
import { type Direction, trailingStart, visualOrder } from './bidi';
import { breakPoints, isNewline } from './break';
import { colourShapes } from './colour';
import { type Decorated, decorate, type Strokes } from './decorations';
import { TextError } from './error';
import { type Hyphen, type ShapedHyphens, softBreak } from './hyphen';
import { type Hyphenators, hyphenPoints } from './hyphenate';
import { itemize, type TextRun } from './itemize';
import { leaderLine } from './leaders';
import { isIgnorable } from './script';
import {
  type Glyph,
  isUnsafeToBreak,
  type LoadedFont,
  placeGlyphs,
  shapeGlyphs,
  spacingOf,
} from './shape';
import { skipInk } from './skip-ink';
import { type TabbedLine, type TabSettings, tabbedLine } from './tabs';

export interface ParagraphStyle {
  /** Fallback chain, most preferred first. */
  fonts: readonly LoadedFont[];
  size: number;
  direction?: Direction;
  lang?: string;
  /** Widen the spaces of every line but the last before a forced break, to fill the width. */
  justify?: boolean;
  /** Divide words where the patterns of their language allow it. */
  hyphenate?: boolean;
  /** Room the first line leaves empty at its start; negative where it starts before the others. */
  firstIndent?: number;
  /** By default no stops are given and the lines start where the box does. */
  tabs?: TabSettings;
  /**
   * `lines` lines from line `from` (default 0) are `width` narrower, for a drop cap or a picture
   * beside them (adr/0218, adr/0219).
   */
  hang?: { from?: number; lines: number; width: number };
  /**
   * Parts of the text with their own settings, in order, each from the end of the one before. The
   * settings above are those of the paragraph: its first font counts for the height of every line.
   */
  spans?: readonly ParagraphSpan[];
}

export interface ParagraphSpan extends Decorated {
  /** Where a click on the part leads. */
  link?: LinkTarget;
  /** The UTF-16 offset in the paragraph's text that the part ends before. */
  end: number;
  fonts: readonly LoadedFont[];
  size: number;
  lang?: string;
  /** How far the text is raised from the baseline, in points; negative where it is lowered. */
  rise?: number;
  /** The size the line makes room for, where that is not the size of the text (adr/0031). */
  base?: number;
  /** Added after each cluster but the last of a line, in points. Joined scripts take none. */
  letterSpacing?: number;
  /** By default as the paragraph says. */
  hyphenate?: boolean;
  /** By default the colour the line is placed in. */
  color?: Paint;
  /**
   * A picture of this size in place of the part's one character, standing on the baseline
   * (adr/0047), or a formula reaching `depth` below it (adr/0117). The part has no spacing,
   * underline or link of its own.
   */
  inline?: {
    width: number;
    height: number;
    depth?: number;
    image?: string;
    formula?: { box: MathBox; fontId: string };
    /**
     * Ruby over the part's characters (adr/0226), each of which is `width` wide: the base and the
     * annotation as set on lines of their own, centred on the whole part, which is never broken.
     */
    ruby?: { width: number; base: RubyLine; annotation: RubyLine };
  };
}

/** A line of ruby: its runs from the left of the line and its top, and its width. */
export interface RubyLine {
  width: number;
  runs: readonly GlyphRun[];
  baseline: number;
  height: number;
}

/** A picture of a line, placed: x from the line's left, y from its top. */
export interface InlinePlace {
  assetId: string;
  x: number;
  y: number;
  width: number;
  height: number;
}

/** A stretch of a line that leads somewhere, measured as its glyphs are. */
export interface LinkSpan {
  x: number;
  width: number;
  target: LinkTarget;
  /** The link's whole visible text, which screen readers say (adr/0233); none where it is redacted. */
  text?: string;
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
  /** Width of the widest part that cannot be broken. Both widths count the first line's indent. */
  minWidth: number;
  /** Width of the widest line when only newlines break it. */
  maxWidth: number;
  /** The height of all the lines at this width. */
  height(width: number): number;
  /** The text of the lines at this width. A part wider than it stands alone on a line. */
  lines(width: number): readonly string[];
  /** The lines at this width. A justified line is that wide, less the first line's indent. */
  spans(width: number): readonly TextLine[];
  /**
   * The glyphs of a line of `spans`, from left to right, with its left end at `x`. Text without a
   * colour of its own takes `color`. Underlines and strikes are added to `decorations`, and the
   * stretches that are links to `links`.
   */
  place(
    line: TextLine,
    options: {
      x: number;
      y: number;
      color: Paint;
      decorations?: LeaderLine[];
      /** Highlights, drawn under the text. */
      highlights?: LeaderLine[];
      links?: LinkSpan[];
      /** The pictures of the line are added here. */
      images?: InlinePlace[];
      /** Where the characters of each run came from is added here, for each run returned. */
      map?: { origin?: Uint32Array; runs: number[]; ends: number[] };
      /** The layers of colour glyphs are added here (adr/0124). */
      shapes?: ColourShape[];
    },
  ): GlyphRun[];
  /** The leaders of a line of `spans`, placed as `place` places its glyphs. */
  leaders(line: TextLine, options: { x: number; y: number; color: Paint }): LeaderLine[];
}

// Widths cross into Taffy as 32-bit floats, which may come back slightly smaller.
const TOLERANCE = 0.01;
// Sixty-fourths of a point are exact as 32-bit floats.
const roundUp = (width: number) => Math.ceil(width * 64) / 64;

// HarfBuzz looks at up to this far around the text it shapes: five characters, each of at most two
// UTF-16 units.
const REACH = 10;

const SOFT_HYPHEN = '\u00ad';

/** The spaces justification widens. */
const isStretchable = (code: number) => code === 0x20 || code === 0xa0;
/** Any space, which shows nothing: those justification widens and those of a set width. */
const isSpace = (code: number) =>
  isStretchable(code) ||
  (code >= 0x2000 && code <= 0x200a) ||
  code === 0x1680 ||
  code === 0x202f ||
  code === 0x205f ||
  code === 0x3000;

/** The settings besides the font that decide how text is shaped. */
interface Shaping {
  size: number;
  lang: string | undefined;
  letterSpacing: number;
  rise: number;
  base: number;
  inline: { width: number; height: number; depth: number } | undefined;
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
  /** The offsets of its tabs, which no run covers. */
  tabs: number[];
  /** The widths of the fields that end at a tab, by the offset each starts at. */
  tabbed: Map<number, number>;
  /** The offsets of its decimal points. */
  points: number[];
  /** The widths before the points of fields, by the offset each starts at. */
  integers: Map<number, number>;
  /** Offsets a line may end before, with the trailing space left out. */
  breaks: { next: number; end: number }[];
  /** The hyphens to show, by the offset the line ends at. */
  hyphens: Map<number, Hyphen>;
  /**
   * For each run that reads against the paragraph, the first of the unbroken stretch of such runs
   * it is in.
   */
  against: Int32Array;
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

const origins = new WeakMap<Segment, Uint32Array>();

/** The offsets in the paragraph's text of a segment's characters, kept for the lines of the segment. */
function originOf(segment: Segment): Uint32Array {
  let found = origins.get(segment);
  if (!found) {
    found = Uint32Array.from(segment.origin);
    origins.set(segment, found);
  }
  return found;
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

/** The offset of the cluster a character was shaped into. */
function clusterOf({ run, glyphs }: ShapedRun, at: number): number {
  // Clusters rise from left to right, and fall in text that reads from right to left.
  const found =
    run.level % 2 === 1
      ? glyphs[firstIndex(glyphs, (glyph) => glyph.cluster <= at)]
      : glyphs[firstIndex(glyphs, (glyph) => glyph.cluster > at) - 1];
  // Characters before the first cluster belong to it.
  return found?.cluster ?? run.start;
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

/** The offset of the first visible character from `from`, or `to` if there is none before it. */
function firstVisible(text: string, from: number, to: number): number {
  let at = from;
  while (at < to) {
    const code = text.codePointAt(at) as number;
    if (!isIgnorable(code)) break;
    at += code > 0xffff ? 2 : 1;
  }
  return at;
}

/** The offset of the last visible character before `to`, or -1 if there is none from `from`. */
function lastVisible(text: string, from: number, to: number): number {
  for (let at = to - 1; at >= from; at--) {
    if (isLowSurrogate(text.charCodeAt(at))) continue;
    if (!isIgnorable(text.codePointAt(at) as number)) return at;
  }
  return -1;
}

/** Glyphs by cluster, from left to right. */
function clusters(glyphs: readonly Glyph[]): Glyph[][] {
  const result: Glyph[][] = [];
  for (const glyph of glyphs) {
    const last = result.at(-1);
    if (last?.[0]?.cluster === glyph.cluster) last.push(glyph);
    else result.push([glyph]);
  }
  return result;
}

/**
 * Adds room beside each cluster, in font units: on its left or on its right. A negative amount takes
 * it away.
 */
function addSpacing(glyphs: readonly Glyph[], units: number, onLeft: boolean): void {
  for (const cluster of clusters(glyphs)) {
    const glyph = cluster[onLeft ? 0 : cluster.length - 1] as Glyph;
    glyph.xAdvance += units;
    if (onLeft) glyph.xOffset += units;
  }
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
  { size, lang, letterSpacing, inline }: Shaping,
  base: number,
): Glyph[] {
  // A picture is the width it was given, whatever the font says of the character.
  if (inline) return placeholders(from, to, font, (inline.width * font.unitsPerEm) / size);
  let first = Math.max(low, from - REACH);
  let last = Math.min(high, to + REACH);
  // Neither end of the window may split a character.
  if (first > low && isLowSurrogate(text.charCodeAt(first))) first--;
  if (last < high && isLowSurrogate(text.charCodeAt(last))) last++;
  const part = { ...run, start: from - first, end: to - first };
  const spacing = spacingOf(run, letterSpacing);
  const glyphs = shapeGlyphs(text.slice(first, last), part, font, lang, spacing !== 0);
  for (const glyph of glyphs) glyph.cluster += first;
  if (spacing !== 0) {
    addSpacing(glyphs, (spacing * font.unitsPerEm) / size, base === 1);
  }
  return glyphs;
}

const isLowSurrogate = (code: number) => code >= 0xdc00 && code <= 0xdfff;

/** A glyph of `advance` font units for each character from `from` to `to`, which draws nothing. */
function placeholders(from: number, to: number, font: LoadedFont, advance: number): Glyph[] {
  const blank = font.font.nominalGlyph(0x20) ?? 0;
  return Array.from({ length: to - from }, (_, i) => ({
    codepoint: blank,
    cluster: from + i,
    flags: 0,
    xAdvance: advance,
    xOffset: 0,
    yOffset: 0,
  }));
}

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

export function createParagraph(text: string, settings: ParagraphStyle): Paragraph {
  const { fonts, size, direction = 'ltr', lang, spans: parts } = settings;
  const { justify = false, firstIndent = 0, tabs = { stops: [], origin: 0 }, hang } = settings;
  const { hyphenate = false } = settings;
  if (direction === 'rtl' && text.includes('\t')) {
    throw new TextError('tabs in right-to-left text are not supported yet');
  }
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
  // Each link's whole visible text (adr/0233): the text of neighbouring spans that lead to the same
  // place, as one, whichever lines it falls on. Redacted text is never part of it.
  const linkTexts = new Map<ParagraphSpan, string>();
  {
    let start = 0;
    let group: ParagraphSpan[] = [];
    let said = '';
    const close = () => {
      // Line breaks, tabs and runs of spaces read as one space.
      let text = '';
      for (const c of said) {
        const blank = c === ' ' || c === '\n' || c === '\t' || c === '\u00a0' || c === '\u2028';
        if (!blank) text += c;
        else if (text !== '' && !text.endsWith(' ')) text += ' ';
      }
      text = text.trimEnd();
      if (text) for (const span of group) linkTexts.set(span, text);
      group = [];
      said = '';
    };
    for (const span of styles) {
      const previous = group[0]?.link;
      if (!span.link || !previous || JSON.stringify(previous) !== JSON.stringify(span.link))
        close();
      if (span.link) {
        group.push(span);
        if (!span.redacted && !span.inline) said += text.slice(start, span.end);
      }
      start = span.end;
    }
    close();
  }
  const styleAt = (offset: number) =>
    Math.min(
      firstIndex(styles, ({ end }) => end > offset),
      styles.length - 1,
    );
  // One number for all styles that shape text alike, and the settings it stands for.
  const numbers = new Map<string, number>();
  const shapings: Shaping[] = [];
  const shaping = styles.map(
    ({ size, lang, letterSpacing = 0, rise = 0, base = size, inline: picture }) => {
      const inline = picture && {
        width: picture.width,
        height: picture.height,
        depth: picture.depth ?? 0,
      };
      const key = JSON.stringify([size, lang, letterSpacing, rise, base, inline]);
      const settings = { size, lang, letterSpacing, rise, base, inline };
      const number = numbers.get(key) ?? shapings.push(settings) - 1;
      numbers.set(key, number);
      return number;
    },
  );
  const byId = new Map(
    styles.flatMap((style) => style.fonts).map((font) => [font.id, font] as const),
  );
  const scaled = ({ font, size }: ShapedRun, units: number) => (units * size) / font.unitsPerEm;
  const base = direction === 'rtl' ? 1 : 0;

  // Kept for this paragraph only.
  const hyphenators: Hyphenators = new Map();
  const shapedHyphens: ShapedHyphens = new Map();
  const divides = styles.some((style) => style.hyphenate ?? hyphenate);
  const marked = styles.some(
    (style) => style.underline || style.strike || style.link || style.highlight,
  );

  const shapeSegment = ([from, to]: [number, number]): Segment => {
    const { text: normal, origin } = normalize(text, from, to);
    const before = new Float64Array(normal.length + 1);
    const safe = new Uint8Array(normal.length + 1);
    // A picture needs no glyph of any font, so its first font is taken to cover it.
    const covering = new Map<number, LoadedFont[]>();
    const styled = (offset: number) => {
      const index = styleAt(origin[offset] as number);
      const { fonts: chain, inline } = styles[index] as ParagraphSpan;
      if (!inline) return { fonts: chain, style: shaping[index] as number };
      let fonts = covering.get(index);
      if (!fonts) {
        fonts = chain
          .slice(0, 1)
          .map((font) => Object.assign(Object.create(font), { covers: () => true }));
        covering.set(index, fonts);
      }
      return { fonts, style: shaping[index] as number, alone: true };
    };
    const offsets = (char: string) => {
      const found: number[] = [];
      for (let at = normal.indexOf(char); at >= 0; at = normal.indexOf(char, at + 1))
        found.push(at);
      return found;
    };
    const tabbed = offsets('\t');
    // The text between tabs, none of which sees beyond them.
    const fields = [0, ...tabbed.map((at) => at + 1)].map((start, i): [number, number] => [
      start,
      tabbed[i] ?? normal.length,
    ]);
    const itemized = fields.flatMap(([start, end]) => {
      if (start === end) return [];
      const found = itemize(normal.slice(start, end), (at) => styled(start + at), direction);
      return found.map((run) => ({
        run: { ...run, start: start + run.start, end: start + run.end },
        field: [start, end] as [number, number],
      }));
    });
    const marksAt = (offset: number) => {
      const style = styles[styleAt(origin[offset] as number)] as ParagraphSpan;
      const { underline = false, strike = false, link, highlight } = style;
      return JSON.stringify([underline, strike, link, highlight]);
    };
    /**
     * The first place inside a ligature where underline, strike or link changes before a letter
     * with a case. Other scripts join letters in ways that cutting them apart would break.
     */
    const splitAt = (glyphs: readonly Glyph[], { start, end }: TextRun) => {
      if (!marked) return undefined;
      const starts = [...new Set(glyphs.map((glyph) => glyph.cluster))].sort((a, b) => a - b);
      for (const [i, from] of starts.entries()) {
        const to = starts[i + 1] ?? end;
        for (let at = Math.max(from, start) + 1; at < to; at++) {
          const char = normal[at] as string;
          const cased = char.toLowerCase() !== char.toUpperCase();
          if (cased && marksAt(at) !== marksAt(at - 1)) return at;
        }
      }
      return undefined;
    };
    const shape = ({ run, field }: (typeof itemized)[number]): ShapedRun[] => {
      // Not those at `run.start`, which may be an invisible character before the first letter.
      const settings = shapings[run.style as number] as Shaping;
      const font = byId.get(run.fontId) as LoadedFont;
      const glyphs = shapeBetween(normal, run, font, [run.start, run.end], field, settings, base);
      const at = splitAt(glyphs, run);
      if (at !== undefined) {
        const head = shape({ run: { ...run, end: at }, field });
        return [...head, ...shape({ run: { ...run, start: at }, field })];
      }
      const shaped = { ...settings, run, font, glyphs };
      for (const glyph of glyphs) {
        const after = glyph.cluster + 1;
        before[after] = (before[after] as number) + scaled(shaped, glyph.xAdvance);
        if (!isUnsafeToBreak(glyph)) safe[glyph.cluster] = 1;
      }
      return [shaped];
    };
    const runs = itemized.flatMap(shape);
    for (let i = 1; i <= normal.length; i++) {
      before[i] = (before[i] as number) + (before[i - 1] as number);
    }
    const hyphens = new Map<number, Hyphen>();
    const runOf = (offset: number) =>
      runs[firstIndex(runs, ({ run }) => run.end > offset)] as ShapedRun;
    const allowed = new Set<number>();
    // A picture breaks as an ideograph does: on either side, but not before closing punctuation.
    let breaking = '';
    for (let at = 0; at < normal.length; at++) {
      const inline = (styles[styleAt(origin[at] as number)] as ParagraphSpan).inline;
      breaking += inline ? '\u4e00' : normal[at];
    }
    // Ruby is never broken inside (adr/0226).
    const rubyOf = (at: number) => {
      const index = styleAt(origin[at] as number);
      return (styles[index] as ParagraphSpan).inline?.ruby ? index : -1;
    };
    for (const { at } of breakPoints(breaking)) {
      if (at > 0 && at < normal.length && rubyOf(at) >= 0 && rubyOf(at) === rubyOf(at - 1)) {
        continue;
      }
      if (at < normal.length && normal[at - 1] === SOFT_HYPHEN) {
        const hyphen = base === 0 ? softBreak(normal, at, runOf, shapedHyphens) : undefined;
        if (hyphen === undefined) continue;
        if (hyphen) hyphens.set(at, hyphen);
      }
      allowed.add(at);
    }
    if (divides && base === 0) {
      const languageAt = (at: number) => {
        const style = styles[styleAt(origin[at] as number)] as ParagraphSpan;
        return (style.hyphenate ?? hyphenate) ? style.lang : undefined;
      };
      for (const at of hyphenPoints(normal, languageAt, hyphenators)) {
        // A word is divided only where Unicode would not break it anyway.
        if (allowed.has(at)) continue;
        const hyphen = softBreak(normal, at, runOf, shapedHyphens);
        if (!hyphen) continue;
        hyphens.set(at, hyphen);
        allowed.add(at);
      }
    }
    // A line may end after any tab, so that no part that cannot be broken holds one.
    for (const at of tabbed) allowed.add(at + 1);

    const breaks = [...allowed]
      .sort((a, b) => a - b)
      .map((at) => ({ next: at, end: normal[at - 1] === ' ' ? at - 1 : at }));
    const against = new Int32Array(runs.length);
    for (const [i, { run }] of runs.entries()) {
      const before = runs[i - 1]?.run;
      against[i] =
        before && before.level > base && run.level > base ? (against[i - 1] as number) : i;
    }
    return {
      text: normal,
      origin,
      from,
      runs,
      before,
      safe,
      tabs: tabbed,
      tabbed: new Map(),
      points: offsets('.'),
      integers: new Map(),
      breaks,
      hyphens,
      against,
    };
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
    shaped: ShapedRun,
    part: [number, number],
    line: [number, number],
  ) => shapeBetween(segment.text, shaped.run, shaped.font, part, line, shaped, base);

  const spaced = shapings.some(({ letterSpacing }) => letterSpacing !== 0);

  /**
   * Of a stretch of runs that read against the paragraph, the one drawn at the line's end. Each
   * level reverses the stretch's parts once more, so the side looked for changes with each.
   */
  const outermost = ({ runs }: Segment, from: number, to: number): number => {
    const level = (i: number) => (runs[i] as ShapedRun).run.level;
    let low = from;
    let high = to;
    let first = true;
    for (let k = base + 1; low < high; k++, first = !first) {
      if (level(first ? low : high) === k) return first ? low : high;
      if (first) {
        let end = low;
        while (end < high && level(end + 1) > k) end++;
        high = end;
      } else {
        let start = high;
        while (start > low && level(start - 1) > k) start--;
        low = start;
      }
    }
    return low;
  };

  /**
   * The cluster at the end of a line, on the right where the paragraph reads from the left, which no
   * spacing follows: an offset in it, and the spacing its run would give it.
   */
  const lineEnd = (segment: Segment, from: number, to: number) => {
    const none = { at: from, spacing: 0 };
    // A hyphen follows the last cluster, so that one keeps its spacing.
    if (!spaced || segment.hyphens.has(to)) return none;
    const { text, runs, against } = segment;
    const last = lastVisible(text, from, to);
    if (last < 0) return none;
    const index = within(segment, last, last + 1)[0];
    let shaped = runs[index] as ShapedRun;
    let at = last;
    // What trails the line is at its end, as is a run that reads as the paragraph does. Otherwise
    // the order of the stretch it is in decides.
    const trails = () => clusterOf(shaped, last) >= trailingStart(text, from, to);
    if (shaped.run.level > base && !trails()) {
      let low = Math.max(against[index] as number, within(segment, from, to)[0]);
      const shown = ({ run }: ShapedRun) =>
        firstVisible(text, Math.max(run.start, from), run.end) < Math.min(run.end, to);
      while (low < index && !shown(runs[low] as ShapedRun)) low++;
      shaped = runs[outermost(segment, low, index)] as ShapedRun;
      const start = Math.max(shaped.run.start, from);
      const end = Math.min(shaped.run.end, to);
      // Its last cluster is at the line's end if it reads as the paragraph does, else its first.
      at =
        shaped.run.level % 2 === base
          ? lastVisible(text, start, end)
          : firstVisible(text, start, end);
      if (at < start || at >= end) return none;
    }
    return { at, spacing: spacingOf(shaped.run, shaped.letterSpacing) };
  };

  /**
   * The width of a field of a line: as first shaped, corrected for what is shaped again near its
   * ends.
   */
  const fieldWidth = (segment: Segment, from: number, to: number): number => {
    const { before, runs } = segment;
    const between = (a: number, b: number) => (before[b] as number) - (before[a] as number);
    let width = between(from, to) - lineEnd(segment, from, to).spacing;
    width += segment.hyphens.get(to)?.width ?? 0;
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

  /** The width of what a field shows left of its first decimal point; all of it without one. */
  const integerWidth = (segment: Segment, from: number, to: number): number => {
    const { points, integers } = segment;
    const point = points[firstIndex(points, (at) => at >= from)];
    if (point === undefined || point >= to) return fieldWidth(segment, from, to);
    const known = integers.get(from);
    if (known !== undefined) return known;
    const drawn = shown(segment, from, to);
    const ordered = visualOrder(drawn.map((piece) => ({ piece, level: piece.run.level })));
    let width = 0;
    // Whether the point reads as a left-to-right paragraph does: no later text is then left of it.
    let level = false;
    scan: for (const { piece } of ordered) {
      const { run } = piece;
      const own = point >= run.start && point < run.end ? clusterOf(piece, point) : -1;
      if (own >= 0) level = run.level === 0;
      for (const glyph of piece.glyphs) {
        if (glyph.cluster === own) break scan;
        width += scaled(piece, glyph.xAdvance);
      }
    }
    // Nor does it then change the shapes left of the point, once the line ends well past it.
    if (level && to - point > REACH) integers.set(from, width);
    return width;
  };

  /** A line's fields and width. `first` is the paragraph's first line. */
  const measureLine = (
    segment: Segment,
    from: number,
    to: number,
    room: number,
    first: boolean,
  ): TabbedLine => {
    const within = segment.tabs.slice(
      firstIndex(segment.tabs, (at) => at >= from),
      firstIndex(segment.tabs, (at) => at >= to),
    );
    const start = tabs.origin + (first ? firstIndent : 0);
    const whole = (a: number, b: number) => {
      if (b === to) return fieldWidth(segment, a, b);
      // A field that ends at a tab is as wide wherever the line ends, so it is shaped once.
      let width = segment.tabbed.get(a);
      if (width === undefined) {
        width = fieldWidth(segment, a, b);
        segment.tabbed.set(a, width);
      }
      return width;
    };
    return tabbedLine(
      [from, to],
      within,
      { stops: tabs.stops, start, room },
      { whole, integer: (a, b) => integerWidth(segment, a, b) },
      TOLERANCE,
    );
  };

  /** The runs of a field in reading order, each with its glyphs. */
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

  /** Takes away the spacing after the last cluster of a line, changing copies of its glyphs. */
  const trimEnd = (segment: Segment, line: ShapedRun[], from: number, to: number) => {
    const { at, spacing } = lineEnd(segment, from, to);
    if (spacing === 0) return line;
    return line.map((piece) => {
      const { run, font, size } = piece;
      if (at < run.start || at >= run.end) return piece;
      let cluster = -1;
      for (const glyph of piece.glyphs) {
        if (glyph.cluster <= at) cluster = Math.max(cluster, glyph.cluster);
      }
      // Characters before the first cluster belong to it.
      if (cluster < 0) cluster = Math.min(...piece.glyphs.map((glyph) => glyph.cluster));
      const glyphs = piece.glyphs.map((glyph) => ({ ...glyph }));
      const own = glyphs.filter((glyph) => glyph.cluster === cluster);
      addSpacing(own, (-spacing * font.unitsPerEm) / size, base === 1);
      return { ...piece, glyphs };
    });
  };

  /**
   * The offsets of the clusters of a line that justification widens: its spaces, but for those drawn
   * at either end, where widening them would leave a gap at the edge. The order is that of drawing,
   * as bidi may take a space from the middle of the text to an end. A cluster's offset may be that
   * of an invisible character before its space.
   */
  const stretched = ({ text }: Segment, line: ShapedRun[], to: number) => {
    const ordered = visualOrder(line.map((piece) => ({ piece, level: piece.run.level })));
    // The character each cluster shows, from left to right.
    const drawn = ordered.flatMap(({ piece }) =>
      clusters(piece.glyphs).map((cluster) => {
        const { cluster: offset } = cluster[0] as Glyph;
        return { offset, code: text.charCodeAt(firstVisible(text, offset, to)) };
      }),
    );
    const first = drawn.findIndex(({ code }) => !isSpace(code));
    if (first < 0) return new Set<number>();
    let last = drawn.length - 1;
    while (isSpace((drawn[last] as (typeof drawn)[number]).code)) last--;
    const between = drawn.slice(first, last).filter(({ code }) => isStretchable(code));
    return new Set(between.map(({ offset }) => offset));
  };

  /** Shares `room` points between the spaces of a line, changing copies of their glyphs. */
  const widen = (line: ShapedRun[], spaces: ReadonlySet<number>, room: number) =>
    line.map((piece) => {
      const units = ((room / spaces.size) * piece.font.unitsPerEm) / piece.size;
      const glyphs = clusters(piece.glyphs).flatMap((cluster) => {
        if (!spaces.has((cluster[0] as Glyph).cluster)) return cluster;
        const last = cluster.at(-1) as Glyph;
        return [...cluster.slice(0, -1), { ...last, xAdvance: last.xAdvance + units }];
      });
      return { ...piece, glyphs };
    });

  /** The runs of a line with the glyphs they are drawn with, but for justification. */
  const shown = (segment: Segment, from: number, to: number) =>
    trimEnd(segment, pieces(segment, from, to), from, to);

  // Pieces are cut apart where what is drawn changes: the colour, the strokes with their font, and
  // where a link leads.
  const paints = styles.map(
    ({ color, underline, strike, link, fonts, inline, highlight, redacted }, i) =>
      // Each picture is a piece of its own.
      inline
        ? `picture ${i}`
        : underline || strike || link || highlight
          ? JSON.stringify([color, underline, strike, fonts[0]?.id, link, highlight, redacted])
          : color && JSON.stringify(color),
  );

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
   * A piece cut where the colour or decoration changes between two clusters, from left to right. Its glyphs stay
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
      style: styles[group.style] as ParagraphSpan,
    }));
    return rtl ? parts.reverse() : parts;
  };

  /** The largest size a line makes room for, or for an empty one that of the place where it is. */
  const lineSize = (segment: Segment, from: number, to: number) => {
    const { runs } = segment;
    const [first, last] = within(segment, from, to);
    let largest = 0;
    for (let i = first; i < last; i++) largest = Math.max(largest, (runs[i] as ShapedRun).base);
    const sizeAt = (offset: number) => {
      const { size, base = size } = styles[styleAt(offset)] as ParagraphSpan;
      return base;
    };
    for (let i = firstIndex(segment.tabs, (at) => at >= from); i < segment.tabs.length; i++) {
      const at = segment.tabs[i] as number;
      if (at >= to) break;
      largest = Math.max(largest, sizeAt(segment.origin[at] as number));
    }
    return largest || sizeAt(segment.from);
  };

  /** The room that raised and lowered text needs above and below a line of this size. */
  const beyond = (segment: Segment, from: number, to: number, size: number) => {
    const [first, last] = within(segment, from, to);
    let above = 0;
    let below = 0;
    for (let i = first; i < last; i++) {
      const run = segment.runs[i] as ShapedRun;
      // A picture stands on the baseline, with the room above it that it needs.
      if (run.inline) {
        above = Math.max(above, run.inline.height + run.rise - ascent * size);
        below = Math.max(below, run.inline.depth - run.rise - descent * size);
      }
      if (run.rise === 0) continue;
      above = Math.max(above, run.rise + ascent * (run.size - size));
      below = Math.max(below, descent * (run.size - size) - run.rise);
    }
    return { above, below };
  };

  // The height of every line for each point of its size, from the first font and those the text is
  // set in, so that other text has no part in it.
  const used = (segments: readonly Segment[]) => {
    const found = new Set(fonts.slice(0, 1));
    for (const { runs } of segments) for (const { font } of runs) found.add(font);
    return [...found];
  };

  // Where each line of `spans` came from, to place it, and the room its spaces are to take up.
  interface Source {
    segment: Segment;
    room: number;
    fields: TabbedLine['fields'];
    gaps: TabbedLine['gaps'];
  }
  const sources = new WeakMap<TextLine, Source>();
  const cache = new Map<number, TextLine[]>();
  function spans(width: number): TextLine[] {
    let result = cache.get(width);
    if (result) return result;
    const found: TextLine[] = [];
    let y = 0;
    for (const segment of segments) {
      // The width of the line that comes next.
      const room = () =>
        (found.length === 0 ? width - firstIndent : width) -
        (hang && found.length >= (hang.from ?? 0) && found.length < (hang.from ?? 0) + hang.lines
          ? hang.width
          : 0);
      const add = (from: number, to: number, full: boolean) => {
        const { origin } = segment;
        const size = lineSize(segment, from, to);
        const { above, below } = beyond(segment, from, to, size);
        const first = found.length === 0;
        const { width: natural, fields, gaps } = measureLine(segment, from, to, room(), first);
        let extra = 0;
        // Only the spaces after the last tab stretch, and none that would move text off its stop.
        const last = fields.at(-1) as (typeof fields)[number];
        if (full && justify && natural < room() && (last.kind ?? 'left') === 'left') {
          const line = pieces(segment, last.from, to);
          if (stretched(segment, line, to).size > 0) extra = room() - natural;
        }
        const line = {
          start: origin[from] as number,
          end: origin[to] as number,
          width: extra ? room() : natural,
          y,
          height: (ascent + descent) * size + above + below,
          baseline: ascent * size + above,
          text: segment.text.slice(from, to),
        };
        y += line.height;
        sources.set(line, { segment, room: extra, fields, gaps });
        found.push(line);
      };
      let start = 0;
      // The last break that the line may end at, by its place in the list.
      let last: number | undefined;
      for (let i = 0; i < segment.breaks.length; i++) {
        const next = segment.breaks[i] as Segment['breaks'][number];
        if (last !== undefined) {
          const first = found.length === 0;
          const { width: needed } = measureLine(segment, start, next.end, room(), first);
          if (needed > room() + TOLERANCE) {
            // A longer line without a hyphen may still fit where this one does not.
            const hyphen = segment.hyphens.get(next.end);
            if (hyphen && needed - hyphen.width <= room() + TOLERANCE) continue;
            const end = segment.breaks[last] as Segment['breaks'][number];
            add(start, end.end, true);
            start = end.next;
            // The breaks after it are looked at again, for the next line.
            i = last;
            last = undefined;
            continue;
          }
        }
        last = i;
      }
      add(start, segment.breaks[last ?? -1]?.end ?? 0, false);
    }
    result = found;
    cache.set(width, result);
    return result;
  }

  const sourceOf = (line: TextLine) => {
    const source = sources.get(line);
    if (!source) throw new TextError('the line is not one of this paragraph');
    return source;
  };

  const measured = used(segments);
  const highest = (value: 'ascender' | 'descender') =>
    Math.max(0, ...measured.map((font) => font[value] / font.unitsPerEm));
  const ascent = highest('ascender');
  const descent = highest('descender');

  // The first width of the first segment is that of the first line, which only text can indent.
  const widest = (widths: (segment: Segment, first: boolean) => number[]) =>
    roundUp(
      segments.reduce((most, segment, i) => {
        const found = widths(segment, i === 0);
        if (i === 0 && segment.text !== '' && found.length > 0) {
          found[0] = (found[0] as number) + firstIndent;
        }
        return Math.max(most, ...found);
      }, 0),
    );

  return {
    // With no room, tabs take none: any may end a line.
    minWidth: widest((segment, first) => {
      let start = 0;
      return segment.breaks.map(({ next, end }, i) => {
        const { width } = measureLine(segment, start, end, 0, first && i === 0);
        start = next;
        return width;
      });
    }),
    maxWidth: widest((segment, first) => [
      measureLine(segment, 0, segment.text.length, Number.POSITIVE_INFINITY, first).width,
    ]),
    height: (width) => {
      const last = spans(width).at(-1);
      return last ? last.y + last.height : 0;
    },
    lines: (width) => spans(width).map((line) => line.text),
    spans,
    place(
      line,
      { x, y, color, decorations = [], highlights = [], links = [], images = [], map, shapes = [] },
    ) {
      /** Notes the stretch of a link, which may continue the one before. */
      const linked = (span: ParagraphSpan, from: number, width: number) => {
        const { link } = span;
        if (!link || width <= 0) return;
        const last = links.at(-1);
        const continues =
          last &&
          Math.abs(last.x + last.width - from) < 1e-3 &&
          JSON.stringify(last.target) === JSON.stringify(link);
        if (continues) last.width = from + width - last.x;
        else {
          const text = linkTexts.get(span);
          links.push({ x: from, width, target: link, ...(text !== undefined && { text }) });
        }
      };
      const { segment, room, fields } = sourceOf(line);
      if (map) map.origin = originOf(segment);
      const hyphen = segment.hyphens.get(fields.at(-1)?.to as number);
      const strokes: Strokes = { underlines: [], strikes: [], highlights: [] };
      const rubied = new Set<ParagraphSpan>();
      const runs = fields.flatMap((field, i) => {
        let pen = x + field.x;
        let drawn = shown(segment, field.from, field.to);
        if (room > 0 && i === fields.length - 1) {
          drawn = widen(drawn, stretched(segment, drawn, field.to), room);
        }
        const ordered = drawn.map((piece) => ({ ...piece, level: piece.run.level }));
        const placed = visualOrder(ordered)
          .flatMap((piece) => coloured(segment, piece))
          .flatMap((piece) => {
            const placed = placeGlyphs(piece.glyphs, segment.text, piece.run, piece.font, {
              size: piece.size,
              x: pen,
              y: y - piece.rise,
              color: piece.style.color ?? color,
              ...(piece.lang !== undefined && { lang: piece.lang }),
            });
            decorate(strokes, piece.style, piece.style.fonts[0] ?? piece.font, {
              x: pen,
              y,
              width: placed.width,
              size: piece.size,
              rise: piece.rise,
              base: piece.base,
              color: piece.style.color ?? color,
            });
            linked(piece.style, pen, placed.width);
            if (piece.style.redacted) {
              // Only the bar: none of the text is written (adr/0216).
              pen += placed.width;
              return [];
            }
            const { inline } = piece.style;
            if (inline?.formula) {
              // Its own glyph runs from the math font, and its rules as strokes.
              const { box, fontId } = inline.formula;
              const at = { fontId, x: pen, baseline: y - piece.rise };
              const drawn = mathRuns(box, { ...at, color: piece.style.color ?? color });
              for (const rule of drawn.rules) {
                const middle = rule.y + rule.height / 2;
                const stroke = { paint: piece.style.color ?? color, width: rule.height };
                strokes.strikes.push({ x: rule.x, y: middle, length: rule.width, stroke });
              }
              pen += placed.width;
              for (const _ of drawn.runs) {
                map?.runs.push(piece.run.start);
                map?.ends.push(pen);
              }
              return drawn.runs;
            }
            if (inline?.ruby) {
              // Drawn once, by the first piece of its part on the line, centred on the whole part.
              const own = piece.style;
              const left = pen;
              pen += placed.width;
              if (rubied.has(own)) return [];
              rubied.add(own);
              const { width, base, annotation } = inline.ruby;
              const baseline = y - piece.rise;
              const top = baseline - base.baseline;
              const moved = (line: RubyLine, lineTop: number) =>
                line.runs.map((run) => ({
                  ...run,
                  x: run.x.map((at) => at + left + (width - line.width) / 2),
                  y: run.y.map((at) => at + lineTop),
                }));
              const drawn = [...moved(base, top), ...moved(annotation, top - annotation.height)];
              for (const _ of drawn) {
                map?.runs.push(piece.run.start);
                map?.ends.push(pen);
              }
              return drawn;
            }
            if (inline && inline.image === undefined) {
              // A place holder, such as the letter a drop cap draws (adr/0218): nothing drawn here.
              pen += placed.width;
              return [];
            }
            if (inline?.image !== undefined) {
              // Drawn as a picture, so that no glyph is written for it.
              const { image: assetId, width, height } = inline;
              images.push({ assetId, x: pen, y: y - piece.rise - height, width, height });
              pen += placed.width;
              return [];
            }
            pen += placed.width;
            map?.runs.push(piece.run.start);
            map?.ends.push(pen);
            return [placed.glyphs];
          });
        if (hyphen && i === fields.length - 1) {
          const { after, run, font, size, lang, glyphs } = hyphen;
          const style = styles[clusterStyle(segment, after, after + 1)] as ParagraphSpan;
          // Its text is a soft hyphen, so that copying a word does not keep it.
          const { rise = 0, base = size } = style;
          const options = { size, x: pen, y: y - rise, color: style.color ?? color };
          const own = placeGlyphs(glyphs, SOFT_HYPHEN, run, font, {
            ...options,
            ...(lang !== undefined && { lang }),
          });
          decorate(strokes, style, style.fonts[0] ?? font, {
            ...options,
            y,
            rise,
            base,
            width: own.width,
          });
          linked(style, pen, own.width);
          if (!style.redacted) placed.push(own.glyphs);
          map?.runs.push(-1);
          map?.ends.push(pen + own.width);
        }
        return placed;
      });
      for (const found of [skipInk(strokes.underlines, runs, byId), strokes.strikes]) {
        for (const stroke of found) decorations.push(stroke);
      }
      for (const stroke of strokes.highlights) highlights.push(stroke);
      for (const run of runs) {
        const font = byId.get(run.fontId);
        if (font?.colour) shapes.push(...colourShapes(run, font.colour, font, font.unitsPerEm));
      }
      return runs;
    },
    leaders(line, { x, y, color }) {
      const { segment, gaps } = sourceOf(line);
      return gaps.flatMap((gap) => {
        const style = styles[styleAt(segment.origin[gap.at] as number)] as ParagraphSpan;
        const options = { x, y, size: style.size, color: style.color ?? color };
        return leaderLine(gap, options) ?? [];
      });
    },
  };
}
