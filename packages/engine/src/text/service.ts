// Measures and lays out text for plugins, with fonts that are already loaded. Item 1.2 adds mixed
// styles, Unicode line breaking and justification.
import type { LineBox } from '../contracts/layout';
import type { ResolvedStyle, TextContent, TextService } from '../contracts/text';
import { renderError } from '../render/error';
import { TextError } from './error';
import { shapeLine } from './line';
import { createParagraph } from './paragraph';
import type { LoadedFont } from './shape';

// The longest word's width is rounded up to a sixty-fourth of a point.
const OVERHANG = 1 / 32;

/** The fonts for a style: its own first, then the fallbacks. */
export type FontChain = (style: ResolvedStyle) => readonly LoadedFont[];

const strongRightToLeft = /[֐-ࣿיִ-﷿ﹰ-ﻼ]/;
const strongLeftToRight = /[A-Za-zÀ-ɏऀ-ॿ]/;

/** `auto` takes the direction of the first letter. */
function directionOf(text: string, style: ResolvedStyle): 'ltr' | 'rtl' {
  if (style.direction !== 'auto') return style.direction;
  for (const char of text) {
    if (strongRightToLeft.test(char)) return 'rtl';
    if (strongLeftToRight.test(char)) return 'ltr';
  }
  return 'ltr';
}

const setting = ({ font, weight, italic, size, color, lang }: ResolvedStyle) =>
  JSON.stringify([font, weight, italic, size, color, lang]);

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
    const direction = directionOf(text, style);
    const paragraph = createParagraph(text, { fonts, size: own.size, direction });
    return { text, own, fonts, direction, paragraph };
  };

  return {
    measure(content) {
      const { minWidth, maxWidth } = prepare(content).paragraph;
      return { min: minWidth, max: maxWidth };
    },

    layout(content, width) {
      const { text, own, fonts, direction, paragraph } = prepare(content);
      if (paragraph.minWidth > width + OVERHANG) {
        throw new TextError('a word is wider than the space for it');
      }
      const height = paragraph.lineHeight * content.style.lineHeight;
      // Extra line height is shared above and below the text.
      const baseline = paragraph.baseline + (height - paragraph.lineHeight) / 2;
      const { align } = content.style;
      let at = 0;
      const lines = paragraph.lines(width).map((line, index): LineBox => {
        const start = text.indexOf(line.split(' ', 1)[0] as string, at);
        for (const word of line.split(' ')) at = text.indexOf(word, at) + word.length;
        const options = { fonts, size: own.size, direction, color: own.color, y: baseline };
        let shaped = shapeLine(line, { ...options, x: 0 });
        const fromRight = align === (direction === 'rtl' ? 'start' : 'end');
        const share = align === 'center' ? 0.5 : fromRight ? 1 : 0;
        if (share > 0) {
          shaped = shapeLine(line, { ...options, x: (width - shaped.width) * share });
        }
        const { lang } = own;
        const runs = lang ? shaped.runs.map((run) => ({ ...run, lang })) : shaped.runs;
        return { y: index * height, height, baseline, runs, start, end: at };
      });
      return { lines, height: lines.length * height };
    },
  };
}
