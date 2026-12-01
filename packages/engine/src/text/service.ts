// Measures and lays out text for plugins, with fonts that are already loaded. Item 1.2 adds
// justification and letter spacing.
import type { LineBox } from '../contracts/layout';
import type { ResolvedStyle, TextContent, TextService } from '../contracts/text';
import { renderError } from '../render/error';
import { firstStrong } from './bidi';
import { TextError } from './error';
import { createParagraph, type ParagraphSpan } from './paragraph';
import type { LoadedFont } from './shape';

// The longest word's width is rounded up to a sixty-fourth of a point.
const OVERHANG = 1 / 32;

/** The fonts for a style: its own first, then the fallbacks. */
export type FontChain = (style: ResolvedStyle) => readonly LoadedFont[];

export function createTextService(chain: FontChain): TextService {
  const prepare = ({ runs, style }: TextContent) => {
    const written = runs.filter((run) => run.text !== '');
    // Empty text is set in the style of its first run.
    const own = (written[0] ?? runs[0])?.style ?? style;
    const spaced = [style, own, ...written.map((run) => run.style)];
    if (style.align === 'justify' || spaced.some((used) => used.letterSpacing !== 0)) {
      throw renderError('render.unsupported', undefined, 'Justified or spaced text.');
    }
    if (runs.some((run) => run.link)) {
      throw renderError('render.unsupported', undefined, 'Links.');
    }
    let text = '';
    const spans = written.map((run): ParagraphSpan => {
      text += run.text;
      const { size, color, lang } = run.style;
      const language = lang === undefined ? {} : { lang };
      return { end: text.length, fonts: chain(run.style), size, color, ...language };
    });
    // `auto` takes the direction of the first letter.
    const direction = style.direction === 'auto' ? firstStrong(text) : style.direction;
    const { size, lang } = own;
    const language = lang === undefined ? {} : { lang };
    // The paragraph's first font, which counts for every line, is that of its own style.
    const fonts = chain(style);
    const paragraph = createParagraph(text, { fonts, size, direction, spans, ...language });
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
      const { lineHeight } = content.style;
      const { align } = content.style;
      const fromRight = align === (direction === 'rtl' ? 'start' : 'end');
      const share = align === 'center' ? 0.5 : fromRight ? 1 : 0;
      const lines = paragraph.spans(width).map((line): LineBox => {
        const height = line.height * lineHeight;
        // Extra line height is shared above and below the text.
        const baseline = line.baseline + (height - line.height) / 2;
        const x = (width - line.width) * share;
        const runs = paragraph.place(line, { x, y: baseline, color: own.color });
        const { start, end } = line;
        return { y: line.y * lineHeight, height, baseline, runs, start, end };
      });
      return { lines, height: paragraph.height(width) * lineHeight };
    },
  };
}
