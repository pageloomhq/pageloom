// What plugins use to set text: they never load fonts or shape glyphs themselves.
import type { FormulaMode, ParagraphFormat, VerticalAlign } from '@pageloom/core';
import type { LinkTarget, Paint } from '@pageloom/display-list';
import type { LineBox } from './layout';

/**
 * A style after names, inheritance and conditions are resolved. Lists are added by item 2.6.
 */
export interface ResolvedStyle {
  /** ID of a template font. */
  font: string;
  weight: number;
  italic: boolean;
  size: number;
  color: Paint;
  underline?: boolean;
  strike?: boolean;
  /** Painted behind the text, from the font's ascent to its descent (adr/0089). */
  highlight?: Paint;
  /** Drawn as a black bar, with none of its text written (adr/0216). */
  redacted?: boolean;
  /** Set smaller, above or below the baseline (adr/0031). */
  script?: 'super' | 'sub';
  /** A multiple of the font's line height. */
  lineHeight: number;
  /** Points added between letters; joined scripts such as Arabic take none. */
  letterSpacing: number;
  align: NonNullable<ParagraphFormat['align']>;
  direction: NonNullable<ParagraphFormat['direction']>;
  /** Points of empty space above and below a paragraph, inside its box (adr/0021). */
  spaceBefore?: number;
  spaceAfter?: number;
  indent?: NonNullable<ParagraphFormat['indent']>;
  /** Where tabs take the text of a paragraph, from the start of its box (adr/0022). */
  tabStops?: NonNullable<ParagraphFormat['tabStops']>;
  lang?: string;
  /** Divide words at line ends, by the patterns of their language (adr/0025). */
  hyphenate?: boolean;
  /** The first letter set down this many lines, with the text beside it (adr/0218). */
  dropCap?: { lines: number; gap: number };
  /** Font families tried, in order, for characters the font does not have. */
  fallback?: readonly string[];
}

/** A formula in a line, in LaTeX; `chem` text is the inside of `\ce{…}`. */
export interface InlineFormula {
  latex: string;
  mode: FormulaMode;
}

/** A picture set in the text, in points, standing for the one character of its run's text. */
export interface InlineImage {
  assetId: string;
  width: number;
  height: number;
}

export interface TextContent {
  /**
   * A run with an `image` has `\uFFFC` as its text. The picture stands on the baseline, may be
   * broken at either side and never inside, and is drawn as a picture, not as a glyph.
   */
  runs: {
    text: string;
    style: ResolvedStyle;
    link?: LinkTarget;
    image?: InlineImage;
    /**
     * A formula in place of the run's one character, `\uFFFC`, on the text baseline at the run's
     * size; it is never broken inside (adr/0117).
     */
    formula?: InlineFormula;
    /**
     * Ruby (adr/0226): this text set at half the run's size, centred above the run's text, which
     * is never broken inside. The wider of the two sets the run's width.
     */
    ruby?: string;
  }[];
  /** The paragraph's settings. */
  style: ResolvedStyle;
  /**
   * Something standing beside the text: lines that reach into the band from `top` (default 0) to
   * `height` below it, from the top of the box, are `width` narrower on the `side` it stands
   * (adr/0219, adr/0220).
   */
  beside?: TextBeside;
  /**
   * Set only the text from this UTF-16 offset of the runs' text on: the rest of a paragraph that
   * continues in a linked frame. It has no first-line indent, space before or drop cap (adr/0225).
   */
  from?: number;
}

export interface TextBeside {
  top?: number;
  height: number;
  width: number;
  side: 'left' | 'right';
}

/** A box of a set height that text is set in (adr/0026). */
export interface TextBox {
  height: number;
  /** Where text with room to spare goes; default `top`. */
  valign?: VerticalAlign;
  /**
   * Shrink text that does not fit, down to this size in points for its smallest run. Without it,
   * text keeps its size.
   */
  minSize?: number;
}

export interface TextService {
  /** Narrowest and widest useful widths. */
  measure(text: TextContent): { min: number; max: number };
  /**
   * Line positions are from the top of `box` when one is given. `height` is always that of the text
   * alone, so text taller than its box overflows it. `scale` is there when the text shrank: its font
   * sizes were multiplied by it.
   */
  layout(
    text: TextContent,
    width: number,
    box?: TextBox,
  ): { lines: LineBox[]; height: number; scale?: number };
}
