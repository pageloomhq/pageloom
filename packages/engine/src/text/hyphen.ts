// What a line shows when it ends at a soft hyphen (adr/0024).
import type { TextRun } from './itemize';
import { isIgnorable } from './script';
import { type Glyph, type LoadedFont, shapeGlyphs } from './shape';

const HYPHEN = '‐';
const HYPHEN_MINUS = '-';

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
): Hyphen | null | undefined {
  let after = at - 1;
  while (after >= 0 && isIgnorable(text.charCodeAt(after))) after--;
  const letter = text[after];
  if (letter === undefined || letter === ' ' || letter === '\t') return undefined;
  const { run, font, size, lang } = runOf(after);
  if (run.level !== 0) return undefined;
  if (letter === HYPHEN || letter === HYPHEN_MINUS) return null;
  for (const char of [HYPHEN, HYPHEN_MINUS]) {
    const own = { ...run, start: 0, end: 1 };
    const glyphs = shapeGlyphs(char, own, font, lang);
    if (glyphs.length === 0 || glyphs.some((glyph) => glyph.codepoint === 0)) continue;
    const units = glyphs.reduce((sum, glyph) => sum + glyph.xAdvance, 0);
    const width = (units * size) / font.unitsPerEm;
    return { after, run: own, font, size, lang, glyphs, width };
  }
  return undefined;
}
