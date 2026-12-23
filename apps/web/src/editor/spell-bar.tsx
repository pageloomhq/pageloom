// Spell check in the editor (build item 5.9, adr/0197): wavy underlines under unknown words, a bar
// with suggestions while the caret is in one, and the on/off button in the top bar.
import type { TemplateDocument } from '@pageloom/core';
import { Button, cn } from '@pageloom/ui';
import { SpellCheck } from 'lucide-react';
import { useEffect, useState, useSyncExternalStore } from 'react';
import { t } from '../i18n';
import { announce, focusText } from './a11y';
import { replaceMatches } from './find';
import {
  checkWords,
  dictionaryFor,
  isWrong,
  type SpellWord,
  suggestionsFor,
  useSpell,
  wordsOf,
} from './spell';
import { useEditor } from './store';
import { lastOf } from './template-index';
import { selectionRects, type TextIndex } from './text-index';
import { collapsed, displayOf, subscribeIndex, textIndex } from './typing';

const useIndex = () => useSyncExternalStore(subscribeIndex, textIndex);
const CHECK_AFTER = 400;

/** The template's dictionary while spell check is on, else null. */
function useLanguage(): string | null {
  const on = useSpell((state) => state.on);
  const language = useEditor((state) => state.template?.language);
  return on ? dictionaryFor(language) : null;
}

/** The words the checker does not know, in the blocks on show. */
function useWrongWords(): { language: string | null; words: SpellWord[] } {
  const language = useLanguage();
  const template = useEditor((state) => state.template);
  const index = useIndex();
  const checked = useSpell((state) => state.checked);
  const added = useSpell((state) => state.added);
  const ignored = useSpell((state) => state.ignored);
  // Every page's marks and the bar ask for the same words: they are found once.
  const words = language && template ? sharedWords(template, index, language) : NO_WORDS;
  useEffect(() => {
    if (!language || words.length === 0) return;
    const timer = setTimeout(
      () =>
        void checkWords(
          language,
          words.map((w) => w.word),
        ),
      CHECK_AFTER,
    );
    return () => clearTimeout(timer);
  }, [language, words]);
  const wrong = language ? sharedWrong(words, language, checked, added, ignored) : NO_WORDS;
  return { language, words: wrong };
}

const NO_WORDS: SpellWord[] = [];
const sharedWords = lastOf((template: TemplateDocument, index: TextIndex, language: string) =>
  wordsOf(template, index.blocks, language),
);
/** `checked`, `added` and `ignored` change what isWrong answers. */
const sharedWrong = lastOf(
  (words: SpellWord[], language: string, _checked: number, _added: unknown, _ignored: unknown) =>
    words.filter((word) => isWrong(language, word.word)),
);

/** Wavy underlines under the unknown words on a page. */
export function SpellMarks({
  page,
  scale,
  index,
}: {
  page: number;
  scale: number;
  index: TextIndex;
}) {
  const { words } = useWrongWords();
  const template = useEditor((state) => state.template);
  if (!template || words.length === 0) return null;
  // Only the words on this page need their places worked out.
  const here = new Set(index.pages.get(page)?.map((text) => text.id));
  const rects = words.flatMap((word) => {
    if (!here.has(word.block)) return [];
    const from = displayOf(template, { block: word.block, offset: word.from });
    const to = displayOf(template, { block: word.block, offset: word.to });
    return (
      selectionRects(index, { block: word.block, offset: from }, { block: word.block, offset: to })
        .get(page)
        ?.map((rect) => ({ ...rect, key: `${word.block}-${word.from}-${rect.x}` })) ?? []
    );
  });
  return (
    <>
      {rects.map((rect) => (
        <div
          key={rect.key}
          data-testid="spell-mark"
          className="pl-spell-mark absolute"
          style={{
            left: rect.x * scale,
            top: (rect.y + rect.height) * scale - 3,
            width: rect.width * scale,
            height: 3,
            backgroundImage:
              'radial-gradient(circle at 1.5px 1.5px, var(--pl-color-danger, #dc2626) 1px, transparent 1.2px)',
            backgroundSize: '4px 3px',
          }}
        />
      ))}
    </>
  );
}

/** Suggestions for the unknown word the caret is in. */
export function SpellBar() {
  const { language, words } = useWrongWords();
  const text = useEditor((state) => state.text);
  const word =
    text && collapsed(text)
      ? words.find(
          (w) =>
            w.block === text.focus.block &&
            text.focus.offset >= w.from &&
            text.focus.offset <= w.to,
        )
      : undefined;
  const [suggestions, setSuggestions] = useState<{ word: string; list: string[] } | null>(null);
  useEffect(() => {
    if (!language || !word) return;
    let gone = false;
    void suggestionsFor(language, word.word).then((list) => {
      if (!gone) setSuggestions({ word: word.word, list });
    });
    return () => {
      gone = true;
    };
  }, [language, word?.word, word]);
  if (!word) return null;
  const list = suggestions?.word === word.word ? suggestions.list : [];
  const replace = (replacement: string) => {
    useEditor.getState().run((template) => replaceMatches(template, [word], replacement));
    announce(t('ed.spell.replaced', 'Replaced with {word}.', { word: replacement }));
    focusText();
  };
  return (
    <div
      role="toolbar"
      aria-label={t('ed.spell.suggestionsFor', 'Spelling of “{word}”', { word: word.word })}
      // Over the pages, not above them: taking room there would move the text away from under the
      // pointer that just clicked it. At the end of the view the caret is not in, so as not to cover it.
      ref={(bar) => {
        const caret = document.querySelector('[data-editor-input]')?.getBoundingClientRect();
        const view = bar?.parentElement?.getBoundingClientRect();
        if (!bar || !caret || !view) return;
        bar.dataset.at = caret.top > view.top + view.height / 2 ? 'top' : 'bottom';
      }}
      className="absolute inset-x-0 z-10 mx-auto flex w-fit max-w-[calc(100%-14rem)] flex-wrap items-center gap-1 rounded-lg border bg-surface px-3 py-1 text-sm shadow-md data-[at=top]:top-8 data-[at=bottom]:bottom-3"
      data-testid="spell-bar"
    >
      <span className="text-fg-muted">
        {t('ed.spell.suggestionsFor', 'Spelling of “{word}”', { word: word.word })}:
      </span>
      {list.length === 0 && (
        <span className="text-fg-muted">{t('ed.spell.noSuggestions', 'No suggestions')}</span>
      )}
      {list.map((suggestion) => (
        <Button key={suggestion} size="sm" variant="outline" onClick={() => replace(suggestion)}>
          {suggestion}
        </Button>
      ))}
      <Button size="sm" variant="ghost" onClick={() => useSpell.getState().add(word.word)}>
        {t('ed.spell.addToDictionary', 'Add to dictionary')}
      </Button>
      <Button size="sm" variant="ghost" onClick={() => useSpell.getState().ignore(word.word)}>
        {t('ed.spell.ignore', 'Ignore')}
      </Button>
    </div>
  );
}

/** Spell check on or off (kept in this browser). */
export function SpellToggle({ className }: { className?: string }) {
  const on = useSpell((state) => state.on);
  const language = useEditor((state) => state.template?.language);
  const available = dictionaryFor(language) !== null;
  return (
    <Button
      variant="ghost"
      size="icon"
      aria-pressed={on && available}
      disabled={!available}
      aria-label={t('ed.spell.toggle', 'Spell check')}
      title={
        available
          ? t('ed.spell.toggle', 'Spell check')
          : t('ed.spell.unavailable', 'No spelling dictionary for this template’s language yet')
      }
      onClick={() => useSpell.getState().toggle()}
      className={cn(className, on && available && 'text-primary')}
    >
      <SpellCheck />
    </Button>
  );
}
