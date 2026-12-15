// Reads the Noto fonts from a folder on disk: by default the repository's assets/fonts.
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { type FontFallbacks, notoFonts } from './index';

const ASSETS = join(import.meta.dirname, '../../../assets/fonts');

/** The Noto fallbacks, read from `dir` when a print first needs each file. */
export function notoFontsFromDisk(dir: string = ASSETS): FontFallbacks {
  return notoFonts(async (file) => new Uint8Array(await readFile(join(dir, file))));
}
