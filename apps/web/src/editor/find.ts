// Find and replace, and word count (docs/specs/rich-text-editor.md, section 9). Searching is plain text
// comparison: what people type is never turned into a pattern (no RegExp on user input).
import {
  deleteText,
  insertText,
  type Marks,
  type Run,
  splitRuns,
  type TemplateDocument,
} from '@pageloom/core';
import { create } from 'zustand';
import { runsOf } from './typing';

export interface FindOptions {
  matchCase: boolean;
  wholeWord: boolean;
}

/** A match in a block's text, in model offsets. */
export interface Match {
  block: string;
  from: number;
  to: number;
}

/** A block's text with each run that is not text as one character (as the caret counts it). */
export const modelText = (runs: readonly Run[]) =>
  runs.map((run) => (run.r === 'text' ? run.text : '\uFFFC')).join('');

/** Lower case that keeps every offset where it was (a letter whose lower case is longer stays). */
function fold(text: string): string {
  let out = '';
  for (const c of text) {
    const lower = c.toLowerCase();
    out += lower.length === c.length ? lower : c;
  }
  return out;
}

const WORD_CHAR = /[\p{L}\p{M}\p{N}_]/u;
const isWordChar = (c: string | undefined) => c !== undefined && WORD_CHAR.test(c);

/** Every match of `query` in the blocks, in their order; matches do not overlap. */
export function findMatches(
  template: TemplateDocument,
  blocks: readonly string[],
  query: string,
  options: FindOptions,
): Match[] {
  if (!query) return [];
  const needle = options.matchCase ? query : fold(query);
  const matches: Match[] = [];
  for (const block of blocks) {
    const runs = runsOf(template, block);
    if (!runs) continue;
    const original = modelText(runs);
    const text = options.matchCase ? original : fold(original);
    let at = text.indexOf(needle);
    while (at >= 0) {
      const end = at + needle.length;
      const whole =
        !options.wholeWord || (!isWordChar(original[at - 1]) && !isWordChar(original[end]));
      if (whole) {
        matches.push({ block, from: at, to: end });
        at = text.indexOf(needle, end);
      } else at = text.indexOf(needle, at + 1);
    }
  }
  return matches;
}

/** The marks of the character at an offset (the text a replacement takes the look of). */
function marksAt(runs: readonly Run[], offset: number): Marks | null {
  const [, after] = splitRuns(runs, offset);
  const run = after[0];
  return run && (run.r === 'text' || run.r === 'field') ? (run.marks ?? null) : null;
}

/** Replaces matches with a text, each taking the look of the text it replaces. */
export function replaceMatches(
  template: TemplateDocument,
  matches: readonly Match[],
  replacement: string,
): TemplateDocument {
  // From the end of each block, so earlier offsets stay right.
  const sorted = [...matches].sort((a, b) =>
    a.block === b.block ? b.from - a.from : a.block < b.block ? -1 : 1,
  );
  let t = template;
  for (const match of sorted) {
    const runs = runsOf(t, match.block) ?? [];
    const marks = marksAt(runs, match.from);
    const target = { block: match.block };
    t = deleteText(t, { target, from: match.from, to: match.to });
    if (replacement) t = insertText(t, { target, at: match.from, text: replacement, marks });
  }
  return t;
}

// ── Counting ────────────────────────────────────────────────────────────────

const words = new Intl.Segmenter(undefined, { granularity: 'word' });
const graphemes = new Intl.Segmenter(undefined, { granularity: 'grapheme' });

export interface Counts {
  words: number;
  /** User-perceived characters (grapheme clusters), with and without spaces. */
  characters: number;
  charactersNoSpaces: number;
  paragraphs: number;
}

/** Words, characters and paragraphs of texts (a field or formula counts as one word). */
export function countText(texts: readonly string[]): Counts {
  const total: Counts = { words: 0, characters: 0, charactersNoSpaces: 0, paragraphs: 0 };
  // Most texts are the same as at the last count: only changed ones are read again.
  const kept = new Map<string, Counts>();
  for (const text of texts) {
    const counts = counted.get(text) ?? kept.get(text) ?? countOne(text);
    kept.set(text, counts);
    total.words += counts.words;
    total.characters += counts.characters;
    total.charactersNoSpaces += counts.charactersNoSpaces;
    total.paragraphs += counts.paragraphs;
  }
  counted = kept;
  return total;
}

/** The texts of the last count, with their counts. */
let counted: ReadonlyMap<string, Counts> = new Map();

function countOne(text: string): Counts {
  const counts: Counts = { words: 0, characters: 0, charactersNoSpaces: 0, paragraphs: 0 };
  const shown = text.replaceAll('\uFFFC', ' x ');
  if (shown.trim()) counts.paragraphs = 1;
  for (const part of words.segment(shown)) if (part.isWordLike) counts.words += 1;
  for (const { segment } of graphemes.segment(text.replaceAll('\uFFFC', ''))) {
    counts.characters += 1;
    if (!/^\s+$/u.test(segment)) counts.charactersNoSpaces += 1;
  }
  return counts;
}

// ── The find bar's state ────────────────────────────────────────────────────

interface FindState {
  open: boolean;
  replace: boolean;
  query: string;
  replacement: string;
  options: FindOptions;
  /** Which match is current, from 0; -1 before the first move. */
  current: number;
  set(patch: Partial<Omit<FindState, 'set'>>): void;
}

export const useFind = create<FindState>((set) => ({
  open: false,
  replace: false,
  query: '',
  replacement: '',
  options: { matchCase: false, wholeWord: false },
  current: -1,
  set: (patch) => set(patch),
}));
