// Which scripts a character belongs to, and how it joins its neighbours. Tables from Unicode, not
// Intl or RegExp classes, so every runtime gives the same answer.
import { decode, find } from './ranges';
import {
  ATTACHED_RANGES,
  EXTENSION_LISTS,
  EXTENSION_RANGES,
  IGNORABLE_RANGES,
  SCRIPT_NAMES,
  SCRIPT_RANGES,
} from './unicode-data';

/** An ISO 15924 code, such as `Arab`. */
export type Script = string;

const names = SCRIPT_NAMES.split(' ');
const lists: readonly (readonly Script[])[] = EXTENSION_LISTS.split(',').map((list) =>
  list.split(' '),
);
const scripts = decode(SCRIPT_RANGES);
const extensions = decode(EXTENSION_RANGES);
const attached = decode(ATTACHED_RANGES);
const ignorable = decode(IGNORABLE_RANGES);

/** Undefined for characters shared between scripts, such as spaces, digits and punctuation. */
export function scriptOf(code: number): Script | undefined {
  const found = find(scripts, code);
  return found === undefined ? undefined : names[found];
}

/**
 * The scripts a character is used in, for those Unicode lists: shared punctuation and marks, and
 * some characters of one script that others borrow.
 */
export function extensionsOf(code: number): readonly Script[] | undefined {
  const found = find(extensions, code);
  return found === undefined ? undefined : lists[found];
}

// Chosen first among the scripts that share a character: the ones most documents are in.
const PREFERRED: readonly Script[] = ['Latn', 'Arab', 'Deva'];

/** The scripts that use a character, the preferred ones first. */
export function byPreference(used: readonly Script[]): Script[] {
  const first = PREFERRED.filter((script) => used.includes(script));
  return [...first, ...used.filter((script) => !first.includes(script))];
}

// Emoji and other pictographs are from this code up.
const PICTOGRAPHS = 0x1f000;

/** The fallbacks for symbols (`Zsym`) and emoji (`Zsye`), the likelier one for a character first. */
export const symbolScripts = (code: number): readonly Script[] =>
  code < PICTOGRAPHS ? ['Zsym', 'Zsye'] : ['Zsye', 'Zsym'];

/** Characters that belong to the one before them: marks, joiners, variation selectors. */
export const isAttached = (code: number): boolean => find(attached, code) !== undefined;

/** Characters HarfBuzz hides, so that no font needs a glyph for them. */
export const isIgnorable = (code: number): boolean => find(ignorable, code) !== undefined;
