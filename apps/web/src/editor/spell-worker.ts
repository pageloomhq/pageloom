// The spell checker (build item 5.9, adr/0197): nspell with Hunspell dictionaries, in its own worker
// so loading a dictionary (seconds for Portuguese) never holds up typing.
import nspell from 'nspell';
import { arabicCorrect, arabicSuggest } from './spell-arabic';

export type SpellRequest =
  | { kind: 'check'; id: number; language: string; words: string[] }
  | { kind: 'suggest'; id: number; language: string; word: string };
export type SpellReply =
  | { kind: 'checked'; id: number; wrong: string[] }
  | { kind: 'suggested'; id: number; suggestions: string[] }
  | { kind: 'failed'; id: number };

const scope = self as unknown as DedicatedWorkerGlobalScope;
const checkers = new Map<string, Promise<ReturnType<typeof nspell>>>();

function checker(language: string) {
  let found = checkers.get(language);
  if (!found) {
    found = Promise.all(
      ['aff', 'dic'].map(async (kind) => {
        const response = await fetch(`/dictionaries/${language}.${kind}`);
        if (!response.ok) throw new Error(`${language}.${kind}: ${response.status}`);
        return response.text();
      }),
    ).then(([aff, dic]) => nspell(aff as string, dic as string));
    checkers.set(language, found);
  }
  return found;
}

/** Words two neighbouring letters apart ("teh" → "the"), the commonest slip, which nspell misses. */
function swaps(spell: ReturnType<typeof nspell>, word: string): string[] {
  const found: string[] = [];
  for (let index = 0; index + 1 < word.length; index++) {
    const swapped = word.slice(0, index) + word[index + 1] + word[index] + word.slice(index + 2);
    // Keep a capital at the start where the word had one.
    const cased =
      index === 0 && word[0] !== word[0]?.toLowerCase()
        ? (swapped[0]?.toUpperCase() ?? '') + swapped.slice(1).toLowerCase()
        : swapped;
    if (cased !== word && spell.correct(cased)) found.push(cased);
  }
  return found;
}

scope.onmessage = async ({ data }: MessageEvent<SpellRequest>) => {
  try {
    const spell = await checker(data.language);
    // Arabic stems take their prefixes and pronouns here: nspell cannot (adr/0229).
    const arabic = data.language === 'ar';
    const correct = (word: string) =>
      arabic ? arabicCorrect(word, (w) => spell.correct(w)) : spell.correct(word);
    if (data.kind === 'check') {
      const wrong = data.words.filter((word) => !correct(word));
      scope.postMessage({ kind: 'checked', id: data.id, wrong } satisfies SpellReply);
    } else {
      const suggestions = [
        ...new Set(
          arabic
            ? arabicSuggest(data.word, (w) => spell.suggest(w))
            : [...swaps(spell, data.word), ...spell.suggest(data.word)],
        ),
      ].slice(0, 5);
      scope.postMessage({ kind: 'suggested', id: data.id, suggestions } satisfies SpellReply);
    }
  } catch {
    scope.postMessage({ kind: 'failed', id: data.id } satisfies SpellReply);
  }
};
