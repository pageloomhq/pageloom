// What a line shows when it ends at a soft hyphen (adr/0024).
import type { TextRun } from './itemize';
import { isIgnorable } from './script';
import { type Glyph, type LoadedFont, shapeGlyphs } from './shape';

const HYPHEN = '‐';
const HYPHEN_MINUS = '-';
/** The characters that show nothing but room: after one, no word is left to divide. */
export const SPACES: ReadonlySet<string> = new Set(
  '\t \u00a0\u1680\u2000\u2001\u2002\u2003\u2004\u2005\u2006\u2007\u2008\u2009\u200a\u202f\u205f\u3000',
);
// A line that ends in one of these needs no hyphen: hyphens, and the figure, en and em dashes.
const DASHES = new Set(`${HYPHEN_MINUS}${HYPHEN}\u2011\u2012\u2013\u2014\u2015`);

export interface Hyphen {
  /** The offset of the letter it follows. */
  after: number;
  run: TextRun;
  font: LoadedFont;
  size: number;
  lang: string | undefined;
  glyphs: Glyph[];
  width: number;
}

/** The part of a shaped run that a hyphen after it is set like. */
interface Before {
  run: TextRun;
  font: LoadedFont;
  size: number;
  lang: string | undefined;
}

/**
 * Whether a line may end at a soft hyphen that ends at `at`: undefined where it may not, null where
 * it may and shows nothing more, and otherwise the hyphen to show. Right-to-left text does not break
 * there yet. `runOf` gives the shaped run of a character.
 */
export function softBreak(
  text: string,
  at: number,
  runOf: (offset: number) => Before,
  shaped: ShapedHyphens = new Map(),
): Hyphen | null | undefined {
  let after = at - 1;
  while (after >= 0 && isIgnorable(text.charCodeAt(after))) after--;
  const letter = text[after];
  if (letter === undefined || SPACES.has(letter)) return undefined;
  const { run, font, size, lang } = runOf(after);
  if (run.level !== 0) return undefined;
  if (DASHES.has(letter)) return null;
  const own = { ...run, start: 0, end: 1 };
  const key = JSON.stringify([font.id, lang, run.script]);
  if (!shaped.has(key)) shaped.set(key, shapeHyphen(own, font, lang));
  const glyphs = shaped.get(key);
  if (!glyphs) return undefined;
  const units = glyphs.reduce((sum, glyph) => sum + glyph.xAdvance, 0);
  const width = (units * size) / font.unitsPerEm;
  return { after, run: own, font, size, lang, glyphs, width };
}

/** The hyphens of a paragraph as shaped, by font, language and script. */
export type ShapedHyphens = Map<string, Glyph[] | undefined>;

/** A hyphen's glyphs; undefined where the font has none. */
function shapeHyphen(run: TextRun, font: LoadedFont, lang: string | undefined) {
  for (const char of [HYPHEN, HYPHEN_MINUS]) {
    const glyphs = shapeGlyphs(char, run, font, lang);
    if (glyphs.length > 0 && glyphs.every((glyph) => glyph.codepoint !== 0)) return glyphs;
  }
  return undefined;
}
