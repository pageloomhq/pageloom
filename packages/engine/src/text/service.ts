// Measures and lays out text for plugins, with fonts that are already loaded.
import type { LineBox } from '../contracts/layout';
import type { ResolvedStyle, TextContent, TextService } from '../contracts/text';
import { renderError } from '../render/error';
import { firstStrong } from './bidi';
import { TextError } from './error';
import { verticalOffset } from './fit';
import { createParagraph, type ParagraphSpan } from './paragraph';
import type { LoadedFont } from './shape';

// The longest word's width is rounded up to a sixty-fourth of a point.
const OVERHANG = 1 / 32;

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

/** A style's tab stops, by rising position. */
const tabStops = ({ tabStops = [] }: ResolvedStyle) =>
  [...tabStops].sort((a, b) => a.position - b.position);

/** The fonts for a style: its own first, then the fallbacks. */
export type FontChain = (style: ResolvedStyle) => readonly LoadedFont[];

export function createTextService(chain: FontChain): TextService {
  const prepare = ({ runs, style }: TextContent) => {
    const written = runs.filter((run) => run.text !== '');
    // Empty text is set in the style of its first run.
    const own = (written[0] ?? runs[0])?.style ?? style;
    if (written.some(({ style }) => style.letterSpacing < -TIGHTEST * style.size)) {
      throw new TextError('letter spacing closes letters up by more than a quarter of their size');
    }
    if (runs.some((run) => run.link)) {
      throw renderError('render.unsupported', undefined, 'Links.');
    }
    let text = '';
    const spans = written.map((run): ParagraphSpan => {
      text += run.text;
      const { size, color, lang, letterSpacing, hyphenate = false } = run.style;
      const language = lang === undefined ? {} : { lang };
      const used = { fonts: chain(run.style), size, color, letterSpacing, hyphenate };
      return { end: text.length, ...used, ...language };
    });
    // `auto` takes the direction of the first letter.
    const direction = style.direction === 'auto' ? firstStrong(text) : style.direction;
    const { size, lang } = own;
    const language = lang === undefined ? {} : { lang };
    // The paragraph's first font, which counts for every line, is that of its own style.
    const fonts = chain(style);
    const indent = indents(style);
    const paragraph = createParagraph(text, {
      fonts,
      size,
      direction,
      spans,
      justify: style.align === 'justify',
      firstIndent: indent.first,
      tabs: { stops: tabStops(style), origin: indent.start },
      ...language,
    });
    return { own, direction, paragraph, indent };
  };

  return {
    measure(content) {
      const { paragraph, indent } = prepare(content);
      const beside = indent.start + indent.end;
      return { min: paragraph.minWidth + beside, max: paragraph.maxWidth + beside };
    },

    layout(content, width, box) {
      const { own, direction, paragraph, indent } = prepare(content);
      const inner = width - indent.start - indent.end;
      if (inner < -OVERHANG) throw new TextError('the indents leave no room for text');
      if (paragraph.minWidth > inner + OVERHANG) {
        throw new TextError('a word is wider than the space for it');
      }
      const { lineHeight, align, spaceBefore = 0, spaceAfter = 0 } = content.style;
      const rtl = direction === 'rtl';
      const fromRight = align === 'center' ? false : align === 'end' ? !rtl : rtl;
      const share = align === 'center' ? 0.5 : fromRight ? 1 : 0;
      const total = spaceBefore + paragraph.height(inner) * lineHeight + spaceAfter;
      const down = box ? verticalOffset(box, total) : 0;
      const lines = paragraph.spans(inner).map((line, i): LineBox => {
        const height = line.height * lineHeight;
        // Extra line height is shared above and below the text.
        const baseline = line.baseline + (height - line.height) / 2;
        // The first line's indent is on the start side.
        const first = i === 0 ? indent.first : 0;
        const left = rtl ? indent.end : indent.start + first;
        const x = left + (inner - first - line.width) * share;
        const at = { x, y: baseline, color: own.color };
        const runs = paragraph.place(line, at);
        const leaders = paragraph.leaders(line, at);
        const { start, end } = line;
        const y = down + spaceBefore + line.y * lineHeight;
        return { y, height, baseline, runs, start, end, ...(leaders.length > 0 && { leaders }) };
      });
      return { lines, height: total };
    },
  };
}
