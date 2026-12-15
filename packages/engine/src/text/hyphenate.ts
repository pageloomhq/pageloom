// Where words may be divided, from the patterns of their language (adr/0025).
/// <reference path="./hyphen-modules.d.ts" />
import createHyphenator from 'hyphen';
import de from 'hyphen/patterns/de-1996.js';
import enGb from 'hyphen/patterns/en-gb.js';
import enUs from 'hyphen/patterns/en-us.js';
import es from 'hyphen/patterns/es.js';
import fr from 'hyphen/patterns/fr.js';
import { SPACES } from './hyphen';

const SHY = '­';
// Shorter words are not divided. Longer ones than any real word are left alone.
const SHORTEST = 5;
const LONGEST = 64;

type Patterns = typeof enUs;

interface Language {
  patterns: Patterns;
  /** The fewest letters before and after a hyphen, as TeX sets them. */
  before: number;
  after: number;
}

const english = (patterns: Patterns): Language => ({ patterns, before: 2, after: 3 });
const other = (patterns: Patterns): Language => ({ patterns, before: 2, after: 2 });
const US = english(enUs);
const GB = english(enGb);
const BY_PRIMARY = new Map<string, Language>([
  ['en', US],
  ['de', other(de)],
  ['fr', other(fr)],
  ['es', other(es)],
]);

/** The patterns for a BCP 47 tag: British English by its region, otherwise by the language. */
function languageOf(tag: string): Language | undefined {
  const [primary = '', ...rest] = tag.toLowerCase().split('-');
  return primary === 'en' && rest.includes('gb') ? GB : BY_PRIMARY.get(primary);
}

// What may stand around a word, and what parts it from another within a token.
const PUNCTUATION = new Set('.,;:!?"()[]{}<>«»‹›“”„‘’‚\'¿¡…');
const SEPARATORS = new Set(["'", '’', '–', '—']);
// What parts one token from the next: spaces, and the zero width space.
const BETWEEN = new Set([...SPACES, ' ', '\u200b']);

// Letters with a case, which all five languages are written in.
const isLetter = (char: string) => char.toLowerCase() !== char.toUpperCase();

/**
 * The words of a text, by their offsets. A token that holds anything but letters between its
 * punctuation, such as a number, an address or a written hyphen, holds none.
 */
function words(text: string): [from: number, to: number][] {
  const found: [number, number][] = [];
  let start = 0;
  for (let end = 0; end <= text.length; end++) {
    if (end < text.length && !BETWEEN.has(text[end] as string)) continue;
    let from = start;
    let to = end;
    while (from < to && PUNCTUATION.has(text[from] as string)) from++;
    while (to > from && PUNCTUATION.has(text[to - 1] as string)) to--;
    const parts: [number, number][] = [];
    let part = from;
    let plain = true;
    for (let i = from; i <= to && plain; i++) {
      if (i < to && !SEPARATORS.has(text[i] as string)) {
        plain = isLetter(text[i] as string);
        continue;
      }
      parts.push([part, i]);
      part = i + 1;
    }
    // One at a time: a call takes only so many arguments, and a token may have any number of parts.
    if (plain) for (const word of parts) found.push(word);
    start = end + 1;
  }
  return found;
}

/** The hyphenators built so far, to use again within one paragraph. */
export type Hyphenators = Map<Language, (word: string) => string>;

/**
 * A hyphenator keeps every word it is given, and some pattern sets have a table that it writes them
 * to. So each paragraph builds its own, with a copy of that table.
 */
function build({ patterns: [levels, tree, exceptions] }: Language) {
  const own = exceptions ? ([levels, tree, { ...exceptions }] as const) : ([levels, tree] as const);
  return createHyphenator(own, { html: false, minWordLength: SHORTEST });
}

/**
 * The offsets a hyphen may divide the words of a text at, rising. `languageAt` gives the language of
 * a word by the offset it starts at.
 */
export function hyphenPoints(
  text: string,
  languageAt: (offset: number) => string | undefined,
  built: Hyphenators = new Map(),
): number[] {
  const found: number[] = [];
  for (const [from, to] of words(text)) {
    if (to - from < SHORTEST || to - from > LONGEST) continue;
    const tag = languageAt(from);
    const language = tag === undefined ? undefined : languageOf(tag);
    if (!language) continue;
    let divide = built.get(language);
    if (!divide) {
      divide = build(language);
      built.set(language, divide);
    }
    let letters = 0;
    for (const char of divide(text.slice(from, to))) {
      if (char !== SHY) letters++;
      else if (letters >= language.before && to - from - letters >= language.after) {
        found.push(from + letters);
      }
    }
  }
  return found;
}
