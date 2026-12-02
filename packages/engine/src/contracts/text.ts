// What plugins use to set text: they never load fonts or shape glyphs themselves.
import type { ParagraphFormat } from '@pageloom/core';
import type { LinkTarget, Paint } from '@pageloom/display-list';
import type { LineBox } from './layout';

/**
 * A style after names, inheritance and conditions are resolved. Decorations and lists are added by
 * items 1.2 and 1.3.
 */
export interface ResolvedStyle {
  /** ID of a template font. */
  font: string;
  weight: number;
  italic: boolean;
  size: number;
  color: Paint;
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
  /** Font families tried, in order, for characters the font does not have. */
  fallback?: readonly string[];
}

export interface TextContent {
  runs: { text: string; style: ResolvedStyle; link?: LinkTarget }[];
  /** The paragraph's settings. */
  style: ResolvedStyle;
}

export interface TextService {
  /** Narrowest and widest useful widths. */
  measure(text: TextContent): { min: number; max: number };
  layout(text: TextContent, width: number): { lines: LineBox[]; height: number };
}
