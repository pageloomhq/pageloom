// The find and replace bar, the highlights of every match, and the word count (docs/specs/
// rich-text-editor.md, section 9).
import type { TemplateDocument } from '@pageloom/core';
import {
  Button,
  cn,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  Input,
} from '@pageloom/ui';
import { CaseSensitive, ChevronDown, ChevronUp, WholeWord, X } from 'lucide-react';
import { useMemo, useState, useSyncExternalStore } from 'react';
import { t } from '../i18n';
import { announce, focusText } from './a11y';
import { countText, findMatches, type Match, modelText, replaceMatches, useFind } from './find';
import { type TextSelection, useEditor } from './store';
import { selectionRects, type TextIndex } from './text-index';
import { collapsed, displayOf, ordered, runsOf, subscribeIndex, textIndex } from './typing';

const useIndex = () => useSyncExternalStore(subscribeIndex, textIndex);

/** The matches of the bar's search in the template now. */
export function useMatches(): Match[] {
  const template = useEditor((state) => state.template);
  const index = useIndex();
  const { open, query, options } = useFind();
  return useMemo(
    () => (open && template ? findMatches(template, index.blocks, query, options) : []),
    [open, template, index, query, options],
  );
}

/** Ctrl+F (find) and Ctrl+H (replace): the bar opens with the selected text as its search. */
export function openFind(replace: boolean) {
  const { template, text } = useEditor.getState();
  let query = useFind.getState().query;
  if (template && text && !collapsed(text) && text.anchor.block === text.focus.block) {
    const [from, to] = ordered(text);
    const selected = modelText(runsOf(template, from.block) ?? []).slice(from.offset, to.offset);
    if (selected && !selected.includes('\uFFFC') && !selected.includes('\n')) query = selected;
  }
  useFind.getState().set({ open: true, replace, query, current: -1 });
  requestAnimationFrame(() => {
    const input = document.querySelector<HTMLInputElement>('[data-find-input]');
    input?.focus();
    input?.select();
  });
}

function selectMatch(match: Match) {
  useEditor.getState().setText({
    anchor: { block: match.block, offset: match.from },
    focus: { block: match.block, offset: match.to },
  });
}

/** The first match at or after the caret, in reading order. */
function firstFrom(matches: readonly Match[], index: TextIndex): number {
  const text = useEditor.getState().text;
  if (!text) return 0;
  const [from] = ordered(text, index);
  const order = (id: string) => index.blocks.indexOf(id);
  const at = matches.findIndex(
    (match) =>
      order(match.block) > order(from.block) ||
      (match.block === from.block && match.from >= from.offset),
  );
  return at < 0 ? 0 : at;
}

export function FindBar() {
  const find = useFind();
  const matches = useMatches();
  const index = useIndex();
  if (!find.open) return null;
  const current = find.current >= 0 && find.current < matches.length ? find.current : -1;
  const go = (direction: 1 | -1) => {
    if (matches.length === 0) return;
    const next =
      current < 0
        ? direction > 0
          ? firstFrom(matches, index)
          : (firstFrom(matches, index) - 1 + matches.length) % matches.length
        : (current + direction + matches.length) % matches.length;
    find.set({ current: next });
    const match = matches[next];
    if (match) selectMatch(match);
  };
  const replaceOne = () => {
    const match = current >= 0 ? matches[current] : undefined;
    if (!match) {
      go(1);
      return;
    }
    const replacement = find.replacement;
    if (!useEditor.getState().run((t) => replaceMatches(t, [match], replacement))) return;
    // The next match takes this one's place in the list.
    const template = useEditor.getState().template as TemplateDocument;
    const after = findMatches(template, index.blocks, find.query, find.options);
    const next = after.findIndex(
      (m) =>
        index.blocks.indexOf(m.block) > index.blocks.indexOf(match.block) ||
        (m.block === match.block && m.from >= match.from + replacement.length),
    );
    if (after.length === 0 || next < 0) {
      find.set({ current: -1 });
      announce(t('ed.findBar.replaced', 'Replaced'));
      return;
    }
    find.set({ current: next });
    const target = after[next];
    if (target) selectMatch(target);
    announce(t('ed.findBar.replaced', 'Replaced'));
  };
  const replaceAll = () => {
    if (matches.length === 0) return;
    const count = matches.length;
    if (useEditor.getState().run((t) => replaceMatches(t, matches, find.replacement))) {
      find.set({ current: -1 });
      announce(
        t(
          'ed.findBar.replacedCount',
          '{count, plural, one {Replaced # match} other {Replaced # matches}}',
          {
            count,
          },
        ),
      );
    }
  };
  const close = () => {
    find.set({ open: false, current: -1 });
    focusText();
  };
  const status =
    find.query === ''
      ? ''
      : matches.length === 0
        ? t('ed.findBar.noMatches', 'No matches')
        : current >= 0
          ? `${current + 1} of ${matches.length}`
          : `${matches.length} ${matches.length === 1 ? 'match' : 'matches'}`;
  const toggle = (key: 'matchCase' | 'wholeWord') =>
    find.set({ options: { ...find.options, [key]: !find.options[key] }, current: -1 });
  return (
    <search
      aria-label={t('ed.findBar.findAndReplace', 'Find and replace')}
      className="absolute top-2 end-4 z-20 grid w-96 gap-1.5 rounded-md border bg-surface p-2 shadow-md"
      onKeyDown={(event) => {
        if (event.key === 'Escape') {
          event.preventDefault();
          event.stopPropagation();
          close();
        }
      }}
    >
      <div className="flex items-center gap-1">
        <Input
          data-find-input
          aria-label={t('ed.findBar.find', 'Find')}
          placeholder={t('ed.findBar.find', 'Find')}
          value={find.query}
          className="h-8 flex-1"
          onChange={(event) => find.set({ query: event.target.value, current: -1 })}
          onKeyDown={(event) => {
            if (event.key === 'Enter') {
              event.preventDefault();
              go(event.shiftKey ? -1 : 1);
            }
          }}
        />
        <span
          role="status"
          className="w-20 text-right text-xs tabular-nums text-fg-muted"
          data-testid="find-status"
        >
          {status}
        </span>
        <Button
          variant="ghost"
          size="icon"
          aria-label={t('ed.findBar.matchCase', 'Match case')}
          aria-pressed={find.options.matchCase}
          className={cn(find.options.matchCase && 'bg-primary/15')}
          onClick={() => toggle('matchCase')}
        >
          <CaseSensitive />
        </Button>
        <Button
          variant="ghost"
          size="icon"
          aria-label={t('ed.findBar.wholeWords', 'Whole words')}
          aria-pressed={find.options.wholeWord}
          className={cn(find.options.wholeWord && 'bg-primary/15')}
          onClick={() => toggle('wholeWord')}
        >
          <WholeWord />
        </Button>
        <Button
          variant="ghost"
          size="icon"
          aria-label={t('ed.findBar.previousMatch', 'Previous match')}
          onClick={() => go(-1)}
        >
          <ChevronUp />
        </Button>
        <Button
          variant="ghost"
          size="icon"
          aria-label={t('ed.findBar.nextMatch', 'Next match')}
          onClick={() => go(1)}
        >
          <ChevronDown />
        </Button>
        <Button
          variant="ghost"
          size="icon"
          aria-label={t('ed.findBar.closeFind', 'Close find')}
          onClick={close}
        >
          <X />
        </Button>
      </div>
      {find.replace ? (
        <div className="flex items-center gap-1">
          <Input
            aria-label={t('ed.findBar.replaceWith', 'Replace with')}
            placeholder={t('ed.findBar.replaceWith', 'Replace with')}
            value={find.replacement}
            className="h-8 flex-1"
            onChange={(event) => find.set({ replacement: event.target.value })}
            onKeyDown={(event) => {
              if (event.key === 'Enter') {
                event.preventDefault();
                replaceOne();
              }
            }}
          />
          <Button variant="outline" size="sm" onClick={replaceOne} disabled={matches.length === 0}>
            {t('ed.findBar.replace', 'Replace')}
          </Button>
          <Button variant="outline" size="sm" onClick={replaceAll} disabled={matches.length === 0}>
            {t('ed.findBar.replaceAll', 'Replace all')}
          </Button>
        </div>
      ) : (
        <button
          type="button"
          className="justify-self-start text-xs text-fg-muted underline"
          onClick={() => find.set({ replace: true })}
        >
          {t('ed.findBar.replace2', 'Replace…')}
        </button>
      )}
    </search>
  );
}

/** Every match on a page, highlighted (the current one is the selection). */
export function FindHighlights({
  page,
  scale,
  index,
}: {
  page: number;
  scale: number;
  index: TextIndex;
}) {
  const matches = useMatches();
  const template = useEditor((state) => state.template);
  if (!template || matches.length === 0) return null;
  const rects = matches.flatMap((match) => {
    const from = displayOf(template, { block: match.block, offset: match.from });
    const to = displayOf(template, { block: match.block, offset: match.to });
    return (
      selectionRects(
        index,
        { block: match.block, offset: from },
        { block: match.block, offset: to },
      )
        .get(page)
        ?.map((rect) => ({ ...rect, key: `${match.block}-${match.from}-${rect.x}` })) ?? []
    );
  });
  return (
    <>
      {rects.map((rect) => (
        <div
          key={rect.key}
          data-testid="find-match"
          className="pl-find-match absolute bg-warning/40 mix-blend-multiply"
          style={{
            left: rect.x * scale,
            top: rect.y * scale,
            width: rect.width * scale,
            height: rect.height * scale,
          }}
        />
      ))}
    </>
  );
}

// ── Word count ──────────────────────────────────────────────────────────────

/** The texts of the selection, or of every text block. */
function textsOf(
  template: TemplateDocument,
  index: TextIndex,
  text: TextSelection | null,
): { texts: string[]; selection: boolean } {
  if (text && !collapsed(text)) {
    const [from, to] = ordered(text, index);
    const first = index.blocks.indexOf(from.block);
    const last = index.blocks.indexOf(to.block);
    const texts = index.blocks.slice(first, last + 1).map((id) => {
      const full = modelText(runsOf(template, id) ?? []);
      return full.slice(
        id === from.block ? from.offset : 0,
        id === to.block ? to.offset : full.length,
      );
    });
    return { texts, selection: true };
  }
  return {
    texts: index.blocks.map((id) => modelText(runsOf(template, id) ?? [])),
    selection: false,
  };
}

export function WordCount() {
  const template = useEditor((state) => state.template);
  const text = useEditor((state) => state.text);
  const index = useIndex();
  const [open, setOpen] = useState(false);
  const { counts, selection, pages } = useMemo(() => {
    if (!template) return { counts: countText([]), selection: false, pages: 0 };
    const { texts, selection } = textsOf(template, index, text);
    return {
      counts: countText(texts),
      selection,
      pages: new Set(index.lines.map((line) => line.page)).size,
    };
  }, [template, text, index]);
  if (!template) return null;
  return (
    <>
      <button
        type="button"
        className="rounded-full border bg-surface px-3 py-1 text-xs tabular-nums text-fg-muted shadow-sm transition-colors duration-(--pl-duration-fast) hover:text-fg"
        onClick={() => setOpen(true)}
        data-testid="word-count"
        aria-keyshortcuts="Control+Shift+C"
      >
        {selection
          ? t(
              'ed.findBar.wordsSelected',
              '{count, plural, one {# word selected} other {# words selected}}',
              { count: counts.words },
            )
          : t('ed.findBar.wordsInAll', '{count, plural, one {# word} other {# words}}', {
              count: counts.words,
            })}
      </button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent
          onCloseAutoFocus={(event) => {
            // Back to the text, where the caret was.
            event.preventDefault();
            focusText();
          }}
        >
          <DialogHeader>
            <DialogTitle>{t('ed.findBar.wordCount', 'Word count')}</DialogTitle>
            <DialogDescription>
              {selection
                ? t('ed.findBar.theSelectedText', 'The selected text.')
                : t('ed.findBar.theWholeTemplate', 'The whole template.')}
            </DialogDescription>
          </DialogHeader>
          <dl className="grid grid-cols-[1fr_auto] gap-x-6 gap-y-1 text-sm">
            {!selection && (
              <>
                <dt>{t('ed.findBar.pages', 'Pages')}</dt>
                <dd className="text-right tabular-nums">{pages}</dd>
              </>
            )}
            <dt>{t('ed.findBar.words', 'Words')}</dt>
            <dd className="text-right tabular-nums" data-testid="count-words">
              {counts.words}
            </dd>
            <dt>{t('ed.findBar.characters', 'Characters')}</dt>
            <dd className="text-right tabular-nums" data-testid="count-characters">
              {counts.characters}
            </dd>
            <dt>{t('ed.findBar.charactersWithoutSpaces', 'Characters without spaces')}</dt>
            <dd className="text-right tabular-nums">{counts.charactersNoSpaces}</dd>
            <dt>{t('ed.findBar.paragraphs', 'Paragraphs')}</dt>
            <dd className="text-right tabular-nums">{counts.paragraphs}</dd>
          </dl>
        </DialogContent>
      </Dialog>
    </>
  );
}

/** Ctrl+Shift+C opens the word count. */
export const openWordCount = () =>
  document.querySelector<HTMLButtonElement>('[data-testid="word-count"]')?.click();
