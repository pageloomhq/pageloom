// Spell check (build item 5.9, adr/0197): the words of the template's text are checked in the
// spell worker against the template language's dictionary; the editor underlines the ones it does
// not know. Words people add are kept in this browser; a word is never sent anywhere.
import type { Run, TemplateDocument } from '@pageloom/core';
import { create } from 'zustand';
import { modelText } from './find';
import type { SpellReply, SpellRequest } from './spell-worker';
import { runsOf } from './typing';

const ON_KEY = 'pageloom.spell';
const WORDS_KEY = 'pageloom.spell.words';

/** The dictionary for a template language, or null where there is none. */
export function dictionaryFor(language: string | undefined): string | null {
  const tag = (language ?? 'en').toLowerCase();
  if (tag === 'en-gb' || tag.startsWith('en-gb-')) return 'en-GB';
  if (tag === 'en' || tag.startsWith('en-')) return 'en';
  if (tag === 'pt' || tag.startsWith('pt-')) return 'pt';
  if (tag === 'hi' || tag.startsWith('hi-')) return 'hi';
  if (tag === 'ar' || tag.startsWith('ar-')) return 'ar';
  return null;
}

function stored<T>(key: string, fallback: T): T {
  try {
    const value = localStorage.getItem(key);
    return value === null ? fallback : (JSON.parse(value) as T);
  } catch {
    return fallback;
  }
}

interface SpellState {
  on: boolean;
  /** Words added by this person, in any language. */
  added: string[];
  /** Words ignored until the editor closes. */
  ignored: string[];
  /** Bumped when more words have been checked. */
  checked: number;
  toggle(): void;
  add(word: string): void;
  ignore(word: string): void;
}

export const useSpell = create<SpellState>((set, get) => ({
  on: stored(ON_KEY, true),
  added: stored<string[]>(WORDS_KEY, []),
  ignored: [],
  checked: 0,
  toggle: () => {
    const on = !get().on;
    localStorage.setItem(ON_KEY, JSON.stringify(on));
    set({ on });
  },
  add: (word) => {
    const added = [...new Set([...get().added, word])];
    localStorage.setItem(WORDS_KEY, JSON.stringify(added));
    set({ added });
  },
  ignore: (word) => set({ ignored: [...get().ignored, word] }),
}));

/** A word of a block, in model offsets. */
export interface SpellWord {
  block: string;
  from: number;
  to: number;
  word: string;
}

const segmenters = new Map<string, Intl.Segmenter>();
const segmenter = (language: string) => {
  let found = segmenters.get(language);
  if (!found) {
    found = new Intl.Segmenter(language, { granularity: 'word' });
    segmenters.set(language, found);
  }
  return found;
};

/**
 * Whether a word is one to check: letters only, not an acronym or a single letter. Scripts without
 * capitals (Devanagari, Arabic) have no acronyms to tell by case.
 */
export function checkable(word: string): boolean {
  if (word.length < 2) return false;
  let cased = false;
  let lower = false;
  for (const c of word) {
    if (c >= '0' && c <= '9') return false;
    if (c === '\uFFFC' || c === '_') return false;
    if (c.toUpperCase() !== c.toLowerCase()) cased = true;
    if (c !== c.toUpperCase()) lower = true;
  }
  return lower || !cased;
}

/** The words of the blocks that the spell checker looks at. */
export function wordsOf(
  template: TemplateDocument,
  blocks: readonly string[],
  language: string,
): SpellWord[] {
  let known = blockWords.get(language);
  if (!known) {
    known = new WeakMap();
    blockWords.set(language, known);
  }
  const words: SpellWord[] = [];
  for (const block of blocks) {
    const runs = runsOf(template, block);
    if (!runs) continue;
    let own = known.get(runs);
    // Blocks may share runs, so the ID is checked too.
    if (!own || (own[0] && own[0].block !== block)) {
      own = [];
      for (const part of segmenter(language).segment(modelText(runs))) {
        if (part.isWordLike && checkable(part.segment))
          own.push({
            block,
            from: part.index,
            to: part.index + part.segment.length,
            word: part.segment,
          });
      }
      known.set(runs, own);
    }
    for (const word of own) words.push(word);
  }
  return words;
}

/** Each block's words, by language and its runs: a change to one block leaves the others' as they are. */
const blockWords = new Map<string, WeakMap<readonly Run[], SpellWord[]>>();

// ── The worker ──────────────────────────────────────────────────────────────

let worker: Worker | null = null;
let nextId = 1;
const waiting = new Map<number, (reply: SpellReply) => void>();

type Ask = SpellRequest extends infer R ? (R extends SpellRequest ? Omit<R, 'id'> : never) : never;

function ask(request: Ask): Promise<SpellReply> {
  if (!worker) {
    worker = new Worker(new URL('./spell-worker.ts', import.meta.url), {
      type: 'module',
      name: 'spell',
    });
    worker.onmessage = ({ data }: MessageEvent<SpellReply>) => {
      waiting.get(data.id)?.(data);
      waiting.delete(data.id);
    };
  }
  const id = nextId++;
  return new Promise((resolve) => {
    waiting.set(id, resolve);
    worker?.postMessage({ ...request, id } as SpellRequest);
  });
}

/** What each word's check said, by `language:word`. */
const known = new Map<string, boolean>();

export function isWrong(language: string, word: string): boolean {
  const { added, ignored } = useSpell.getState();
  if (added.includes(word) || ignored.includes(word)) return false;
  return known.get(`${language}:${word}`) === false;
}

/** Checks the words not checked yet; the editor draws again once they are. */
export async function checkWords(language: string, words: readonly string[]): Promise<void> {
  const fresh = [...new Set(words)].filter((word) => !known.has(`${language}:${word}`));
  if (fresh.length === 0) return;
  for (const word of fresh) known.set(`${language}:${word}`, true);
  const reply = await ask({ kind: 'check', language, words: fresh });
  if (reply.kind !== 'checked') return;
  for (const word of reply.wrong) known.set(`${language}:${word}`, false);
  if (reply.wrong.length > 0) useSpell.setState((state) => ({ checked: state.checked + 1 }));
}

export async function suggestionsFor(language: string, word: string): Promise<string[]> {
  const reply = await ask({ kind: 'suggest', language, word });
  return reply.kind === 'suggested' ? reply.suggestions : [];
}
