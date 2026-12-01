// Measures and lays out text for plugins, with fonts that are already loaded. Item 1.2 adds mixed
// styles, Unicode line breaking and justification.
import type { LineBox } from '../contracts/layout';
import type { ResolvedStyle, TextContent, TextService } from '../contracts/text';
import { renderError } from '../render/error';
import { firstStrong } from './bidi';
import { TextError } from './error';
import { createParagraph } from './paragraph';
import type { LoadedFont } from './shape';

// The longest word's width is rounded up to a sixty-fourth of a point.
const OVERHANG = 1 / 32;

/** The fonts for a style: its own first, then the fallbacks. */
export type FontChain = (style: ResolvedStyle) => readonly LoadedFont[];

const setting = ({ font, weight, italic, size, color, lang, fallback }: ResolvedStyle) =>
  JSON.stringify([font, weight, italic, size, color, lang, fallback]);

export function createTextService(chain: FontChain): TextService {
  const prepare = ({ runs, style }: TextContent) => {
    // The paragraph is set in the style of its runs, which must agree for now.
    const own = runs[0]?.style ?? style;
    if (runs.some((run) => setting(run.style) !== setting(own))) {
      throw renderError('render.unsupported', undefined, 'Different styles in one paragraph.');
    }
    if (style.align === 'justify' || [style, own].some((used) => used.letterSpacing !== 0)) {
      throw renderError('render.unsupported', undefined, 'Justified or spaced text.');
    }
    if (runs.some((run) => run.link)) {
      throw renderError('render.unsupported', undefined, 'Links.');
    }
    const text = runs.map((run) => run.text).join('');
    const fonts = chain(own);
    // `auto` takes the direction of the first letter.
    const direction = style.direction === 'auto' ? firstStrong(text) : style.direction;
    const { size, lang } = own;
    const language = lang === undefined ? {} : { lang };
    const paragraph = createParagraph(text, { fonts, size, direction, ...language });
    return { own, direction, paragraph };
  };

  return {
    measure(content) {
      const { minWidth, maxWidth } = prepare(content).paragraph;
      return { min: minWidth, max: maxWidth };
    },

    layout(content, width) {
      const { own, direction, paragraph } = prepare(content);
      if (paragraph.minWidth > width + OVERHANG) {
        throw new TextError('a word is wider than the space for it');
      }
      const natural = paragraph.metrics(width);
      const height = natural.lineHeight * content.style.lineHeight;
      // Extra line height is shared above and below the text.
      const baseline = natural.baseline + (height - natural.lineHeight) / 2;
      const { align } = content.style;
      const fromRight = align === (direction === 'rtl' ? 'start' : 'end');
      const share = align === 'center' ? 0.5 : fromRight ? 1 : 0;
      const lines = paragraph.spans(width).map((line, index): LineBox => {
        const x = (width - line.width) * share;
        const runs = paragraph.place(line, { x, y: baseline, color: own.color });
        const { start, end } = line;
        return { y: index * height, height, baseline, runs, start, end };
      });
      return { lines, height: lines.length * height };
    },
  };
}
