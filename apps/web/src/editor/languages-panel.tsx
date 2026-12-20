// The Languages tab (build item 5.5, adr/0173): the language of the template's own text, the data
// field that picks a language, and each paragraph's and heading's text in other languages. Texts are
// plain, with fields written as {{path}}; a page of the translation is drawn by the shared worker.
import {
  addLanguage,
  isLanguageTag,
  type Run,
  removeLanguage,
  setTemplateLanguage,
  setTranslation,
  type TemplateDocument,
  translatableTexts,
  translateTemplate,
} from '@pageloom/core';
import { Button, Input, Label, NativeSelect } from '@pageloom/ui';
import { Plus, Trash2 } from 'lucide-react';
import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { getEngine } from '../engine/shared';
import { locale, t } from '../i18n';
import { announce } from './a11y';
import { previewData } from './data-model';
import { useEditor } from './store';
import { fieldLabel, shownText } from './text-view';

/** A language's name in the studio's language, with its tag: "German (de)". */
function languageName(tag: string): string {
  try {
    const name = new Intl.DisplayNames([locale()], { type: 'language' }).of(tag);
    return name && name !== tag ? `${name} (${tag})` : tag;
  } catch {
    return tag;
  }
}

/** Plain text with {{path}} fields, as runs. Scanned by hand: no pattern runs on the text. */
export function runsFromText(value: string): Run[] {
  const runs: Run[] = [];
  let at = 0;
  while (at < value.length) {
    const open = value.indexOf('{{', at);
    const close = open < 0 ? -1 : value.indexOf('}}', open + 2);
    const path = close < 0 ? '' : value.slice(open + 2, close).trim();
    if (open < 0 || close < 0 || path === '' || path.includes('{')) {
      runs.push({ r: 'text', text: value.slice(at) });
      break;
    }
    if (open > at) runs.push({ r: 'text', text: value.slice(at, open) });
    runs.push({ r: 'field', path });
    at = close + 2;
  }
  return runs;
}

const textOf = (runs: readonly Run[]) =>
  runs.map((run) => (run.r === 'field' ? fieldLabel(run.path) : shownText([run]))).join('');

function OwnLanguage({ template }: { template: TemplateDocument }) {
  const run = useEditor((state) => state.run);
  const languageId = useId();
  const fromId = useId();
  const [problem, setProblem] = useState<string | null>(null);
  return (
    <div className="grid gap-2">
      <Label htmlFor={languageId}>
        {t('ed.languages.ownLanguage', 'Language of the template’s text')}
      </Label>
      <Input
        id={languageId}
        key={`language-${template.language ?? ''}`}
        defaultValue={template.language ?? ''}
        placeholder="en"
        onBlur={(event) => {
          const value = event.target.value.trim();
          if (value === (template.language ?? '')) return;
          if (value !== '' && !isLanguageTag(value)) {
            setProblem(t('ed.languages.badTag', 'Write a language tag, such as en, de or pt-BR.'));
            return;
          }
          setProblem(null);
          run((tpl) => setTemplateLanguage(tpl, { language: value === '' ? null : value }));
        }}
      />
      {problem && <p className="text-xs text-danger">{problem}</p>}
      <Label htmlFor={fromId}>
        {t('ed.languages.languageFrom', 'Data field that picks the language')}
      </Label>
      <Input
        id={fromId}
        key={`from-${template.languageFrom ?? ''}`}
        defaultValue={template.languageFrom ?? ''}
        placeholder="customer.language"
        onBlur={(event) => {
          const value = event.target.value.trim();
          if (value === (template.languageFrom ?? '')) return;
          run((tpl) => setTemplateLanguage(tpl, { languageFrom: value === '' ? null : value }));
        }}
      />
      <p className="text-xs text-fg-muted">
        {t(
          'ed.languages.howPicked',
          'A request can name a language; otherwise this field’s value picks it. Text that has no translation stays as written.',
        )}
      </p>
    </div>
  );
}

function Preview({ template, language }: { template: TemplateDocument; language: string }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const dataSet = useEditor((state) => state.dataSet);
  const [page, setPage] = useState(1);
  const [pages, setPages] = useState(0);
  const [failed, setFailed] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    const shown = translateTemplate(template, language).template;
    const ratio = Math.min(2, window.devicePixelRatio || 1);
    getEngine()
      .thumbnail(shown, previewData(template, dataSet), page, 0.4 * ratio)
      .then(({ bitmap, pages: count }) => {
        const canvas = ref.current;
        if (!live) return;
        setPages(count);
        setFailed(null);
        if (!bitmap || !canvas) return;
        canvas.width = bitmap.width;
        canvas.height = bitmap.height;
        canvas.style.width = `${bitmap.width / ratio}px`;
        canvas.getContext('2d')?.drawImage(bitmap, 0, 0);
      })
      .catch((error: Error) => live && setFailed(error.message));
    return () => {
      live = false;
    };
  }, [template, language, page, dataSet]);
  return (
    <figure className="grid gap-1">
      <canvas
        ref={ref}
        className="max-w-full border bg-white"
        role="img"
        aria-label={t('ed.languages.previewOf', 'Page {page} in {language}', {
          page,
          language: languageName(language),
        })}
        data-testid="language-preview"
      />
      <figcaption className="flex items-center gap-2 text-xs text-fg-muted">
        {failed ??
          t('ed.languages.pageOf', 'Page {page} of {pages}', { page, pages: Math.max(pages, 1) })}
        <Button variant="ghost" size="sm" disabled={page <= 1} onClick={() => setPage(page - 1)}>
          {t('ed.languages.previousPage', 'Previous page')}
        </Button>
        <Button
          variant="ghost"
          size="sm"
          disabled={page >= pages}
          onClick={() => setPage(page + 1)}
        >
          {t('ed.languages.nextPage', 'Next page')}
        </Button>
      </figcaption>
    </figure>
  );
}

export function LanguagesPanel() {
  const template = useEditor((state) => state.template);
  const run = useEditor((state) => state.run);
  const languages = useMemo(() => Object.keys(template?.translations ?? {}), [template]);
  const [chosen, setChosen] = useState<string | null>(null);
  const [adding, setAdding] = useState('');
  const [problem, setProblem] = useState<string | null>(null);
  const addId = useId();
  const texts = useMemo(() => (template ? translatableTexts(template) : []), [template]);
  if (!template) return null;
  const current = chosen && languages.includes(chosen) ? chosen : (languages[0] ?? null);
  const translated = current ? (template.translations?.[current] ?? {}) : {};
  const done = texts.filter(({ id }) => translated[id]).length;

  const add = () => {
    const tag = adding.trim();
    if (!isLanguageTag(tag) || tag === template.language) {
      setProblem(t('ed.languages.badTag', 'Write a language tag, such as en, de or pt-BR.'));
      return;
    }
    if (run((tpl) => addLanguage(tpl, { language: tag }))) {
      setProblem(null);
      setAdding('');
      setChosen(tag);
      announce(t('ed.languages.added', '{language} added', { language: languageName(tag) }));
    }
  };

  return (
    <section
      className="grid gap-4 p-3"
      aria-label={t('ed.languages.languages', 'Languages')}
      data-testid="languages-panel"
    >
      <OwnLanguage template={template} />
      <div className="grid gap-2 border-t pt-3">
        <Label htmlFor={addId}>{t('ed.languages.addLanguage', 'Add a language')}</Label>
        <div className="flex gap-2">
          <Input
            id={addId}
            value={adding}
            placeholder="de"
            onChange={(event) => setAdding(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter') add();
            }}
          />
          <Button variant="outline" size="sm" onClick={add}>
            <Plus aria-hidden /> {t('ed.languages.add', 'Add')}
          </Button>
        </div>
        {problem && <p className="text-xs text-danger">{problem}</p>}
      </div>
      {current && (
        <div className="grid gap-3 border-t pt-3">
          <div className="flex items-end gap-2">
            <div className="grid flex-1 gap-1">
              <Label htmlFor={`${addId}-into`}>
                {t('ed.languages.translateInto', 'Translate into')}
              </Label>
              <NativeSelect
                id={`${addId}-into`}
                value={current}
                onChange={(event) => setChosen(event.target.value)}
              >
                {languages.map((tag) => (
                  <option key={tag} value={tag}>
                    {languageName(tag)}
                  </option>
                ))}
              </NativeSelect>
            </div>
            <Button
              variant="ghost"
              size="sm"
              aria-label={t('ed.languages.remove', 'Remove {language}', {
                language: languageName(current),
              })}
              onClick={() => run((tpl) => removeLanguage(tpl, { language: current }))}
            >
              <Trash2 aria-hidden />
            </Button>
          </div>
          <p className="text-xs text-fg-muted" data-testid="translated-count">
            {t('ed.languages.done', '{done} of {total} texts translated', {
              done,
              total: texts.length,
            })}
          </p>
          <ul className="grid gap-3">
            {texts.map(({ id, runs }) => {
              const own = textOf(runs);
              return (
                <li key={id} className="grid gap-1">
                  <span className="text-xs text-fg-muted" dir="auto">
                    {own || t('ed.languages.empty', '(empty)')}
                  </span>
                  <textarea
                    key={`${current}-${id}-${textOf(translated[id] ?? [])}`}
                    aria-label={t('ed.languages.textIn', '{text}, in {language}', {
                      text: own.slice(0, 60),
                      language: languageName(current),
                    })}
                    lang={current}
                    dir="auto"
                    rows={Math.min(4, Math.max(1, Math.ceil(own.length / 40)))}
                    className="w-full resize-y rounded-md border bg-surface p-2 text-sm"
                    defaultValue={textOf(translated[id] ?? [])}
                    onBlur={(event) => {
                      const value = event.target.value;
                      if (value === textOf(translated[id] ?? [])) return;
                      run((tpl) =>
                        setTranslation(tpl, {
                          language: current,
                          id,
                          runs: value.trim() === '' ? null : runsFromText(value),
                        }),
                      );
                    }}
                  />
                </li>
              );
            })}
          </ul>
          <Preview template={template} language={current} />
        </div>
      )}
    </section>
  );
}
