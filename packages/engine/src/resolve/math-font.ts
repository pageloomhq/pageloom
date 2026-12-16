// The math font of a document (adr/0117): the first fallback for the script `Zmth` that has an OpenType
// MATH table. Asked for only where a block sets a formula.
import type { ResourceProvider } from '../contracts/resources';
import { type MathFont, mathFont } from '../math/font';
import { renderError } from '../render/error';
import type { FontCache } from '../text/font-cache';
import { type FontData, loadFont } from '../text/shape';

/** The script code the provider lists math fonts under (ISO 15924, mathematical notation). */
export const MATH_SCRIPT = 'Zmth';

// The MATH table of each file is read once.
const known = new WeakMap<Uint8Array, MathFont | null>();

export async function loadMathFont(
  provider: ResourceProvider,
  cache?: FontCache,
  path?: string,
): Promise<{ font: MathFont; file: FontData }> {
  const files = await provider.fallbackFonts(MATH_SCRIPT, { weight: 400, style: 'normal' });
  for (const file of files) {
    let font = known.get(file.data);
    if (font === undefined) {
      const loaded = cache ? await cache.font(file) : loadFont(file);
      font = mathFont(file, loaded) ?? null;
      known.set(file.data, font);
    }
    if (font) return { font, file };
  }
  throw renderError(
    'resource.font_missing',
    path,
    `Formulas need a math font: a font with a MATH table listed for the script ${MATH_SCRIPT}.`,
  );
}
