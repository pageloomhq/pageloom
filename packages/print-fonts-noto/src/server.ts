// Reads the Noto fonts from a folder on disk: the `fonts` folder beside a built bundle, or else the
// repository's assets/fonts.
import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { type FontFallbacks, notoFonts } from './index';

const here = import.meta.dirname;
const BUNDLED = join(here, 'fonts');
const ASSETS = existsSync(BUNDLED) ? BUNDLED : join(here, '../../../assets/fonts');

/** The Noto fallbacks, read from `dir` when a print first needs each file. */
export function notoFontsFromDisk(dir: string = ASSETS): FontFallbacks {
  return notoFonts(async (file) => new Uint8Array(await readFile(join(dir, file))));
}
