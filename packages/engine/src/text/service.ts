// Measures and lays out text for plugins, with fonts that are already loaded.
import type { LinkTarget, Paint } from '@pageloom/display-list';
import type { ColourShape, LeaderLine, LineBox } from '../contracts/layout';
import type { ResolvedStyle, TextBox, TextContent, TextService } from '../contracts/text';
import type { MathFont } from '../math/font';
import { layoutFormula } from '../math/formula';
import { renderError } from '../render/error';
import { firstStrong } from './bidi';
import { TextError } from './error';
import { checkBox, shrinkScale, verticalOffset } from './fit';
import { copyLines, type LayoutCache, textKey } from './layout-cache';
import { linkAddress } from './link';
import { createParagraph, type InlinePlace, type LinkSpan, type ParagraphSpan } from './paragraph';
import type { LoadedFont } from './shape';

// The longest word's width is rounded up to a sixty-fourth of a point.
const OVERHANG = 1 / 32;
/** The most lines that stand beside a picture: each more is one more pass over the text. */
const MOST_BESIDE = 200;
/** No lines narrowed. */
const NONE: { from: number; lines: number } = { from: 0, lines: 0 };

/** Where a paragraph's lines start and end within its box, from its start side (adr/0021). */
function indents({ indent = {} }: ResolvedStyle) {
  const { start = 0, end = 0, firstLine = 0, hanging = 0 } = indent;
  if (firstLine && hanging) {
    throw new TextError('it has both a first line and a hanging indent');
  }
  const first = firstLine - hanging;
  if (start + first < 0) throw new TextError('an indent puts a line outside its box');
  return { start, end, first };
}

// Letters closed up by more than this share of their size run into each other, or go backwards.
const TIGHTEST = 0.25;

/** The height of capitals, as a share of the size, that drop caps are fitted to (adr/0218). */
const CAP_HEIGHT = 0.7;

type Held = TextContent['runs'][number] & { capHolder?: boolean };

const graphemes = new Intl.Segmenter(undefined, { granularity: 'grapheme' });

/**
 * A paragraph's drop cap: its first letter, and the runs with that letter held by a place of no
 * width, so the text keeps its offsets (adr/0218). None where the paragraph asks for none, or
 * starts with a picture, a formula or a space.
 */
function dropCapOf(runs: TextContent['runs'], style: ResolvedStyle) {
  if (!style.dropCap) return undefined;
  const written = runs.filter((run) => run.text !== '');
  const first = written[0];
  if (!first || first.image || first.formula) return undefined;
  const letter = graphemes.segment(first.text)[Symbol.iterator]().next().value?.segment;
  if (!letter || letter.trim() === '') return undefined;
  const holder = `\uFFFC${'\u2060'.repeat(letter.length - 1)}`;
  const rest = first.text.slice(letter.length);
  const held: Held[] = [
    { ...first, text: holder, capHolder: true },
    ...(rest === '' ? [] : [{ ...first, text: rest }]),
    ...written.slice(1),
  ];
  return { text: letter, style: first.style, runs: held };
}

/** The bar redacted text is drawn as (adr/0216). */
const REDACTION: Paint = { kind: 'solid', color: [0, 0, 0] };
// Heights are sums of fractions, which may pass a box of exactly their size by a rounding error.
const ROUNDING = 1e-6;

/** A link as it is written. Whether its block is in the document is known once pages are. */
function target(link: LinkTarget): LinkTarget {
  if ('url' in link) return { url: linkAddress(link.url) };
  if (link.blockId === '') throw renderError('render.link', undefined, 'It names no block.');
  return link;
}

/** The size and rise a style's text is drawn with, by the metrics of its first font. */
function drawnAs({ size, script }: ResolvedStyle, font: LoadedFont | undefined, scale: number) {
  const own = size * scale;
  if (!script || !font) return { size: own };
  const metrics = script === 'super' ? font.superscript : font.subscript;
  const share = own / font.unitsPerEm;
  return { size: metrics.size * share, rise: metrics.rise * share, base: own };
}

/** The smallest share of their own sizes that text may be shrunk to. */
function smallestScale({ runs, style }: TextContent, minSize: number, chain: FontChain): number {
  const written = runs.filter((run) => run.text !== '');
  const styles = written.length > 0 ? written.map((run) => run.style) : [style];
  // Negative letter spacing keeps its points, so it limits how small its letters can get.
  const tightest = styles.map((own) => {
    const { size } = drawnAs(own, chain(own)[0], 1);
    return (-own.letterSpacing / (TIGHTEST * size)) * (1 + 1e-12);
  });
  return Math.max(minSize / Math.min(...styles.map(({ size }) => size)), ...tightest);
}

/** A style's tab stops, by rising position. */
const tabStops = ({ tabStops = [] }: ResolvedStyle) =>
  [...tabStops].sort((a, b) => a.position - b.position);

/** The fonts for a style: its own first, then the fallbacks. */
export type FontChain = (style: ResolvedStyle) => readonly LoadedFont[];

export function createTextService(
  chain: FontChain,
  cache?: LayoutCache,
  /** The math font, for text with formulas in it (adr/0117). */
  math?: () => MathFont,
): TextService {
  /** The lines of `narrowed` are narrower for what stands beside the text (adr/0219). */
  const prepare = ({ runs, style, beside: by }: TextContent, scale = 1, narrowed = NONE) => {
    const cap = dropCapOf(runs, style);
    if (cap && by) throw new TextError('a paragraph with a drop cap cannot wrap beside a picture');
    const written: Held[] = cap ? cap.runs : runs.filter((run) => run.text !== '');
    // Empty text is set in the style of its first run.
    const own = (written[0] ?? runs[0])?.style ?? style;
    const closed = ({ style }: (typeof written)[number]) =>
      style.letterSpacing < -TIGHTEST * drawnAs(style, chain(style)[0], scale).size;
    if (written.some(closed)) {
      throw new TextError('letter spacing closes letters up by more than a quarter of their size');
    }
    let text = '';
    const spans = written.map((run): ParagraphSpan => {
      text += run.text;
      if (run.capHolder) {
        // The drop cap's letter keeps its place in the text but is drawn beside the lines (adr/0218).
        const fonts = chain(run.style);
        const { size } = drawnAs(run.style, fonts[0], scale);
        const inline = { width: 0, height: 0 };
        return { end: text.length, fonts, size, color: run.style.color, letterSpacing: 0, inline };
      }
      const {
        color,
        lang,
        letterSpacing,
        hyphenate = false,
        underline,
        strike,
        highlight,
        redacted,
      } = run.style;
      const fonts = chain(run.style);
      const drawn = drawnAs(run.style, fonts[0], scale);
      const language = lang === undefined ? {} : { lang };
      if (run.formula) {
        if (run.text !== '\uFFFC') throw new TextError('a formula stands for one character');
        if (!math) throw new TextError('formulas need a math font');
        const font = math();
        const box = layoutFormula(font, run.formula, drawn.size, 'text');
        const inline = {
          width: box.width,
          height: box.ascent,
          depth: box.descent,
          formula: { box, fontId: font.id },
        };
        return { end: text.length, fonts, size: drawn.size, color, letterSpacing: 0, inline };
      }
      if (run.ruby !== undefined) {
        const inline = rubySet(run.text, run.ruby, run.style, scale);
        return { end: text.length, fonts, size: drawn.size, color, letterSpacing: 0, inline };
      }
      if (run.image) {
        // One character stands for the picture, which has no marks of its own.
        if (run.text !== '\uFFFC') throw new TextError('a picture stands for one character');
        const { assetId, width, height } = run.image;
        const inline = { width: width * scale, height: height * scale, image: assetId };
        return { end: text.length, fonts, size: drawn.size, color, letterSpacing: 0, inline };
      }
      const used = { fonts, ...drawn, color, letterSpacing, hyphenate };
      // Redacted text keeps its width, but has a black bar and no strokes or link (adr/0216).
      const strokes = redacted
        ? { redacted, highlight: REDACTION }
        : {
            ...(underline && { underline }),
            ...(strike && { strike }),
            ...(highlight && { highlight }),
          };
      const link = !redacted && run.link && { link: target(run.link) };
      return { end: text.length, ...used, ...language, ...strokes, ...link };
    });
    // `auto` takes the direction of the first letter.
    const direction = style.direction === 'auto' ? firstStrong(text) : style.direction;
    const { lang } = own;
    const size = own.size * scale;
    const language = lang === undefined ? {} : { lang };
    // The paragraph's first font, which counts for every line, is that of its own style.
    const fonts = chain(style);
    const indent = indents(style);
    const drop = cap && dropCapSet(cap, style, fonts, scale, direction);
    const paragraph = createParagraph(text, {
      ...(drop && { hang: { lines: drop.lines, width: drop.width + drop.gap } }),
      ...(by &&
        narrowed.lines > 0 && {
          hang: { from: narrowed.from, lines: narrowed.lines, width: by.width },
        }),
      fonts,
      size,
      direction,
      spans,
      justify: style.align === 'justify',
      firstIndent: indent.first,
      tabs: { stops: tabStops(style), origin: indent.start },
      ...language,
    });
    return { own, direction, paragraph, indent, drop };
  };

  /**
   * Ruby (adr/0226): the base and the annotation, each set on one line of its own, the annotation
   * at half the size. The run's characters share the wider one's width, as one unbreakable piece
   * that reaches the annotation's height above the base's top.
   */
  const rubySet = (base: string, ruby: string, style: ResolvedStyle, scale: number) => {
    if (base === '' || ruby === '') throw new TextError('ruby needs a base and an annotation');
    const plain: ResolvedStyle = {
      ...style,
      lineHeight: 1,
      align: 'start',
      direction: 'auto',
      letterSpacing: 0,
      underline: false,
      strike: false,
    };
    for (const key of ['spaceBefore', 'spaceAfter', 'indent', 'tabStops', 'dropCap'] as const) {
      delete plain[key];
    }
    const small = { ...plain, size: plain.size / 2 };
    const line = (text: string, own: ResolvedStyle) => {
      const content: TextContent = { runs: [{ text, style: own }], style: own };
      const width = service.measure(content).max;
      const [set] = service.layout(content, width + 1).lines;
      if (!set) throw new TextError('ruby needs a base and an annotation');
      return { width, runs: set.runs, baseline: set.baseline, height: set.height };
    };
    const scaled = (own: ResolvedStyle) => ({ ...own, size: own.size * scale });
    const under = line(base, scaled(plain));
    const over = line(ruby, scaled(small));
    const width = Math.max(under.width, over.width);
    return {
      // Each character of the base takes an equal share of the width.
      width: width / base.length,
      height: under.baseline + over.height,
      ruby: { width, base: under, annotation: over },
    };
  };

  /** The large letter, set with the fonts of the first run, its top at the first line's capitals. */
  const dropCapSet = (
    cap: NonNullable<ReturnType<typeof dropCapOf>>,
    style: ResolvedStyle,
    fonts: readonly LoadedFont[],
    scale: number,
    direction: 'ltr' | 'rtl',
  ) => {
    const { lines, gap } = style.dropCap as NonNullable<ResolvedStyle['dropCap']>;
    const body = fonts[0] as LoadedFont;
    const size = style.size * scale;
    const advance = ((body.ascender + body.descender) / body.unitsPerEm) * size * style.lineHeight;
    // Capitals are about 0.7 em tall in the fonts that come with Pageloom.
    const capSize = ((lines - 1) * advance + CAP_HEIGHT * size) / CAP_HEIGHT;
    const capFonts = chain(cap.style);
    const letter = createParagraph(cap.text, {
      fonts: capFonts,
      size: capSize,
      direction,
      spans: [{ end: cap.text.length, fonts: capFonts, size: capSize, color: cap.style.color }],
    });
    const line = letter.spans(Number.POSITIVE_INFINITY)[0] as ReturnType<typeof letter.spans>[0];
    return {
      lines,
      gap: gap * scale,
      advance,
      width: line.width,
      letter,
      line,
      color: cap.style.color,
    };
  };

  /** The largest scale at which the text fits its box. */
  const fitted = (content: TextContent, width: number, box: TextBox & { minSize: number }) => {
    const { lineHeight, spaceBefore = 0, spaceAfter = 0 } = content.style;
    const fits = (scale: number) => {
      const { paragraph, indent } = prepare(content, scale);
      const inner = width - indent.start - indent.end;
      if (paragraph.minWidth > inner + OVERHANG) return false;
      const height = spaceBefore + paragraph.height(inner) * lineHeight + spaceAfter;
      return height <= box.height + ROUNDING;
    };
    const sizes = content.runs.filter((run) => run.text !== '').map((run) => run.style.size);
    const largest = sizes.length > 0 ? Math.max(...sizes) : content.style.size;
    return shrinkScale(fits, { largest, floor: smallestScale(content, box.minSize, chain) });
  };

  const service: TextService = {
    measure(content) {
      const { paragraph, indent, drop } = prepare(content);
      const beside = indent.start + indent.end + (drop ? drop.width + drop.gap : 0);
      return { min: paragraph.minWidth + beside, max: paragraph.maxWidth + beside };
    },

    layout(content, width, box) {
      if (box) checkBox(box);
      const { minSize } = box ?? {};
      const scale = box && minSize !== undefined ? fitted(content, width, { ...box, minSize }) : 1;
      const { beside: by } = content;
      if (by && box && (box.minSize !== undefined || (box.valign ?? 'top') !== 'top')) {
        throw new TextError('text that shrinks or is not at the top of its box cannot wrap');
      }
      let prepared = prepare(content, scale);
      const { own, direction, indent, drop } = prepared;
      const inner = width - indent.start - indent.end;
      const hung = drop ? drop.width + drop.gap : 0;
      if (inner < -OVERHANG) throw new TextError('the indents leave no room for text');
      for (const { image } of content.runs) {
        if (image && image.width * scale > inner + OVERHANG) {
          throw new TextError('a picture is wider than the space for it');
        }
      }
      if (prepared.paragraph.minWidth > inner - (by?.width ?? 0) + OVERHANG) {
        throw new TextError('a word is wider than the space for it');
      }
      const { lineHeight, align, spaceBefore = 0, spaceAfter = 0 } = content.style;
      // Lines beside the picture are narrower, which can make more of them and move them down: the
      // narrowed lines grow to take in every line that reaches into its band (adr/0219, adr/0220).
      let narrowed = NONE;
      for (let pass = 0; by && pass < MOST_BESIDE; pass += 1) {
        const top = by.top ?? 0;
        const bottom = top + by.height;
        const reaching = prepared.paragraph.spans(inner).flatMap((line, i) => {
          const from = spaceBefore + line.y * lineHeight;
          const to = from + line.height * lineHeight;
          return from < bottom - ROUNDING && to > top + ROUNDING ? [i] : [];
        });
        if (reaching.length === 0) break;
        const end = narrowed.from + narrowed.lines;
        const from =
          narrowed.lines > 0
            ? Math.min(narrowed.from, reaching[0] as number)
            : (reaching[0] as number);
        const last = Math.max(narrowed.lines > 0 ? end : 0, (reaching.at(-1) as number) + 1);
        if (from === narrowed.from && last - from === narrowed.lines) break;
        narrowed = { from, lines: last - from };
        prepared = prepare(content, scale, narrowed);
      }
      const { paragraph } = prepared;
      const rtl = direction === 'rtl';
      const fromRight = align === 'center' ? false : align === 'end' ? !rtl : rtl;
      const share = align === 'center' ? 0.5 : fromRight ? 1 : 0;
      // A drop cap takes its lines even when the text is shorter.
      const textHeight = Math.max(
        paragraph.height(inner) * lineHeight,
        drop ? drop.lines * drop.advance : 0,
      );
      const total = spaceBefore + textHeight + spaceAfter;
      const down = box ? verticalOffset(box, total) : 0;
      // The first lines are narrower beside a drop cap, at the start side, or beside a picture.
      const narrow = drop
        ? { from: 0, lines: drop.lines, width: hung, shift: !rtl }
        : by
          ? { ...narrowed, width: by.width, shift: by.side === 'left' }
          : { ...NONE, width: 0, shift: false };
      const lines = paragraph.spans(inner).map((line, i): LineBox => {
        const height = line.height * lineHeight;
        // Extra line height is shared above and below the text.
        const baseline = line.baseline + (height - line.height) / 2;
        // The first line's indent is on the start side.
        const first = i === 0 ? indent.first : 0;
        const beside = i >= narrow.from && i < narrow.from + narrow.lines ? narrow.width : 0;
        const left = (rtl ? indent.end : indent.start + first) + (narrow.shift ? beside : 0);
        const x = left + (inner - first - beside - line.width) * share;
        const at = { x, y: baseline, color: own.color };
        const decorations: LeaderLine[] = [];
        const highlights: LeaderLine[] = [];
        const found: LinkSpan[] = [];
        const pictures: InlinePlace[] = [];
        const shapes: ColourShape[] = [];
        const where: { origin?: Uint32Array; runs: number[]; ends: number[] } = {
          runs: [],
          ends: [],
        };
        const runs = paragraph.place(line, {
          ...at,
          decorations,
          highlights,
          links: found,
          images: pictures,
          map: where,
          shapes,
        });
        const leaders = paragraph.leaders(line, at);
        const { start, end } = line;
        const y = down + spaceBefore + line.y * lineHeight;
        const strokes = {
          ...(pictures.length > 0 && { images: pictures }),
          ...(leaders.length > 0 && { leaders }),
          ...(decorations.length > 0 && { decorations }),
          ...(highlights.length > 0 && { highlights }),
          ...(shapes.length > 0 && { shapes }),
          ...(found.length > 0 && {
            // As high as the line, from its top.
            links: found.map(({ x, width, target, text }) => ({
              rect: { x, y: 0, width, height },
              target,
              ...(text !== undefined && { text }),
            })),
          }),
        };
        const map = where.origin && {
          origin: where.origin,
          runs: where.runs,
          ends: where.ends,
        };
        return { y, height, baseline, runs, start, end, ...(map && { map }), ...strokes };
      });
      const top = lines[0];
      if (drop && top) {
        // Drawn with the first line, its baseline on that of the last line it spans.
        const last = lines[drop.lines - 1];
        const down = last
          ? last.y - top.y + last.baseline
          : top.baseline + (drop.lines - 1) * drop.advance;
        const x = rtl ? indent.end + inner - drop.width : indent.start + indent.first;
        const placed = drop.letter.place(drop.line, { x, y: down, color: drop.color ?? own.color });
        top.runs = [...placed, ...top.runs];
      }
      return { lines, height: total, ...(scale < 1 && { scale }) };
    },
  };
  // A paragraph continued in a linked frame is set as its text from `from` on (adr/0225).
  const flowing: TextService = {
    measure: (content) => service.measure(continuation(content)),
    layout(content, width, box) {
      const made = service.layout(continuation(content), width, box);
      return content.from ? { ...made, lines: shifted(made.lines, content.from) } : made;
    },
  };
  return cache ? remembered(flowing, chain, cache, math) : flowing;
}

/**
 * The part of a paragraph from UTF-16 offset `from` on, as set in a linked frame (adr/0225): it
 * has no first-line indent, no space before and no drop cap: every line is set as a paragraph's
 * lines after its first.
 */
function continuation(content: TextContent): TextContent {
  const { from } = content;
  if (!from) return content;
  let left = from;
  const runs: TextContent['runs'] = [];
  for (const run of content.runs) {
    if (left >= run.text.length) {
      left -= run.text.length;
      continue;
    }
    runs.push(left > 0 ? { ...run, text: run.text.slice(left) } : run);
    left = 0;
  }
  const { dropCap: _cap, spaceBefore: _before, indent, ...style } = content.style;
  const { firstLine: _first, hanging: _hanging, ...rest } = indent ?? {};
  const { from: _from, ...kept } = content;
  return {
    ...kept,
    runs,
    style: { ...style, indent: rest },
  };
}

/** Lines of a continuation, with offsets in the whole paragraph's text. */
function shifted(lines: LineBox[], from: number): LineBox[] {
  const origins = new Map<Uint32Array, Uint32Array>();
  return lines.map((line) => {
    if (!line.map) return { ...line, start: line.start + from, end: line.end + from };
    let origin = origins.get(line.map.origin);
    if (!origin) {
      origin = line.map.origin.map((offset) => offset + from);
      origins.set(line.map.origin, origin);
    }
    return {
      ...line,
      start: line.start + from,
      end: line.end + from,
      map: { ...line.map, origin },
    };
  });
}

/** The service, answering from `cache` what it has been asked before (adr/0058). */
function remembered(
  service: TextService,
  chain: FontChain,
  cache: LayoutCache,
  math?: () => MathFont,
): TextService {
  // Formulas are laid out in the math font, which the key names where there are any.
  const withMath = (key: string, content: TextContent) =>
    content.runs.some((run) => run.formula) ? `${key}\n${math?.().id ?? ''}` : key;
  return {
    measure(content) {
      const key = withMath(textKey('measure', content, chain), content);
      const found = cache.find(key) as { min: number; max: number } | undefined;
      if (found) return { ...found };
      const made = service.measure(content);
      cache.keep(key, { ...made });
      return made;
    },
    layout(content, width, box) {
      const key = withMath(textKey('layout', content, chain, width, box), content);
      const found = cache.find(key) as ReturnType<TextService['layout']> | undefined;
      if (found) return { ...found, lines: copyLines(found.lines) };
      const made = service.layout(content, width, box);
      // Kept as it was made: the caller's own copy is the one it may change.
      cache.keep(key, { ...made, lines: copyLines(made.lines) });
      return made;
    },
  };
}
