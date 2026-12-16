// The math font of a document (adr/0117): the first fallback for the script `Zmth` that has an OpenType
// MATH table. Asked for only where a block sets a formula.
import type { PageloomError } from '@pageloom/core';
import type { ResourceProvider } from '../contracts/resources';
import { type MathFont, mathFont } from '../math/font';
import { renderError } from '../render/error';
import type { FontCache } from '../text/font-cache';
import { type FontData, loadFont } from '../text/shape';

/** The script code the provider lists math fonts under (ISO 15924, mathematical notation). */
export const MATH_SCRIPT = 'Zmth';

// The MATH table of each file is read once.
const known = new WeakMap<Uint8Array, MathFont | null>();

const REGULAR = { weight: 400, style: 'normal' } as const;

async function asMath(file: FontData, cache?: FontCache): Promise<MathFont | undefined> {
  let font = known.get(file.data);
  if (font === undefined) {
    const loaded = cache ? await cache.font(file) : loadFont(file);
    font = mathFont(file, loaded) ?? null;
    known.set(file.data, font);
  }
  return font ?? undefined;
}

/** The math font: the family asked for if the provider has it with a MATH table, else the first `Zmth` one. */
export async function loadMathFont(
  provider: ResourceProvider,
  cache?: FontCache,
  path?: string,
  family?: string,
): Promise<{ font: MathFont; file: FontData; warnings: PageloomError[] }> {
  const warnings: PageloomError[] = [];
  if (family !== undefined) {
    const file = await provider
      .font({ id: 'math', family, source: 'builtin' }, REGULAR)
      .catch(() => undefined);
    const font = file && (await asMath(file, cache));
    if (file && font) return { font, file, warnings };
    const reason = file ? 'It has no MATH table.' : 'It is not available.';
    const error = renderError('resource.font_missing', path, `The math font ${family}: ${reason}`);
    warnings.push(...error.errors);
  }
  for (const file of await provider.fallbackFonts(MATH_SCRIPT, REGULAR)) {
    const font = await asMath(file, cache);
    if (font) return { font, file, warnings };
  }
  throw renderError(
    'resource.font_missing',
    path,
    `Formulas need a math font: a font with a MATH table listed for the script ${MATH_SCRIPT}.`,
  );
}
