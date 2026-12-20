import { describe, expect, test } from 'bun:test';
import { lintTemplate } from '../lint/linter';
import type { Block, TemplateDocument } from '../model/types';
import { validateTemplate } from '../model/validate';
import { CommandError } from './error';
import {
  addLanguage,
  isLanguageTag,
  matchLanguage,
  removeLanguage,
  setTemplateLanguage,
  setTranslation,
  templateLanguages,
  translateTemplate,
} from './translations';

const text = (value: string) => [{ r: 'text' as const, text: value }];

const doc = (): TemplateDocument => ({
  formatVersion: 2,
  language: 'en',
  fonts: [{ id: 'body', family: 'Noto Sans', source: 'builtin' }],
  sections: [
    {
      id: 's',
      page: { size: 'A4', margins: { top: 36, right: 36, bottom: 36, left: 36 } },
      header: { default: [{ id: 'h1', t: 'paragraph', runs: text('Invoice') }] },
      body: [
        { id: 'title', t: 'heading', level: 1, runs: text('Thank you') },
        {
          id: 'list',
          t: 'list',
          ordered: false,
          items: [[{ id: 'item', t: 'paragraph', runs: text('Paid by card') }]],
        } as Block,
        { id: 'use', t: 'component', ref: 'note' } as Block,
      ],
    },
  ],
  components: { note: [{ id: 'note-p', t: 'paragraph', runs: text('Kind regards') }] },
});

describe('language tags', () => {
  test('letters, digits and hyphens', () => {
    expect(isLanguageTag('pt-BR')).toBe(true);
    expect(isLanguageTag('zh-Hant')).toBe(true);
    expect(isLanguageTag('')).toBe(false);
    expect(isLanguageTag('en_GB')).toBe(false);
    expect(isLanguageTag('-en')).toBe(false);
    expect(isLanguageTag('x'.repeat(36))).toBe(false);
  });

  test('match the same tag, then the same primary language', () => {
    expect(matchLanguage(['de', 'pt-BR'], 'PT-br')).toBe('pt-BR');
    expect(matchLanguage(['de', 'pt-BR'], 'pt')).toBe('pt-BR');
    expect(matchLanguage(['pt', 'pt-BR'], 'pt-PT')).toBe('pt');
    expect(matchLanguage(['de'], 'fr')).toBeUndefined();
  });
});

describe('translating a template', () => {
  const german = () => {
    let t = addLanguage(doc(), { language: 'de' });
    t = setTranslation(t, { language: 'de', id: 'title', runs: text('Danke') });
    t = setTranslation(t, { language: 'de', id: 'item', runs: text('Mit Karte bezahlt') });
    t = setTranslation(t, { language: 'de', id: 'h1', runs: text('Rechnung') });
    return setTranslation(t, {
      language: 'de',
      id: 'note-p',
      runs: text('Mit freundlichen Grüßen'),
    });
  };

  test('swaps the text of paragraphs and headings everywhere, keeping the rest', () => {
    const source = german();
    expect(validateTemplate(source).ok).toBe(true);
    const { template, language, unavailable } = translateTemplate(source, 'de-AT');
    expect(language).toBe('de');
    expect(unavailable).toBe(false);
    const body = template.sections[0]?.body ?? [];
    expect(body[0]).toMatchObject({ id: 'title', t: 'heading', level: 1, runs: text('Danke') });
    expect((body[1] as { items: Block[][] }).items[0]?.[0]).toMatchObject({
      runs: text('Mit Karte bezahlt'),
    });
    expect(template.sections[0]?.header?.default?.[0]).toMatchObject({ runs: text('Rechnung') });
    expect(template.components?.note?.[0]).toMatchObject({
      runs: text('Mit freundlichen Grüßen'),
    });
    expect(template.language).toBe('de');
    // The source is not changed.
    expect(source.sections[0]?.body[0]).toMatchObject({ runs: text('Thank you') });
  });

  test('keeps its own text for its own language, nothing asked, or a language it lacks', () => {
    const source = german();
    expect(translateTemplate(source, 'en').template).toBe(source);
    expect(translateTemplate(source, undefined)).toEqual({
      template: source,
      language: 'en',
      unavailable: false,
    });
    expect(translateTemplate(source, 'en-GB').unavailable).toBe(false);
    const french = translateTemplate(source, 'fr');
    expect(french.template).toBe(source);
    expect(french.unavailable).toBe(true);
  });

  test('a block without a translation keeps its text', () => {
    let t = addLanguage(doc(), { language: 'de' });
    t = setTranslation(t, { language: 'de', id: 'title', runs: text('Danke') });
    const body = translateTemplate(t, 'de').template.sections[0]?.body ?? [];
    expect((body[1] as { items: Block[][] }).items[0]?.[0]).toMatchObject({
      runs: text('Paid by card'),
    });
  });
});

describe('language commands', () => {
  test('set and remove the language, its source field, languages and texts', () => {
    let t = setTemplateLanguage(doc(), { language: 'en-GB', languageFrom: 'customer.language' });
    expect(t.language).toBe('en-GB');
    expect(t.languageFrom).toBe('customer.language');
    t = addLanguage(t, { language: 'hi' });
    expect(templateLanguages(t)).toEqual(['en-GB', 'hi']);
    t = setTranslation(t, { language: 'hi', id: 'title', runs: text('धन्यवाद') });
    t = setTranslation(t, { language: 'hi', id: 'title', runs: null });
    expect(t.translations).toEqual({ hi: {} });
    t = removeLanguage(t, { language: 'hi' });
    t = setTemplateLanguage(t, { language: null, languageFrom: null });
    expect('translations' in t || 'language' in t || 'languageFrom' in t).toBe(false);
  });

  test('refuse bad tags, the own language and blocks that cannot be translated', () => {
    expect(() => addLanguage(doc(), { language: 'en' })).toThrow(CommandError);
    expect(() => addLanguage(doc(), { language: 'de_DE' })).toThrow(CommandError);
    expect(() => setTemplateLanguage(doc(), { language: 'not a tag' })).toThrow(CommandError);
    expect(() => setTranslation(doc(), { language: 'de', id: 'list', runs: text('x') })).toThrow(
      CommandError,
    );
  });
});

describe('lint', () => {
  test('reports bad tags and translations of blocks that are gone', () => {
    const t: TemplateDocument = {
      ...doc(),
      translations: { de_DE: {}, de: { gone: text('Weg') } },
    };
    expect(lintTemplate(t).map((issue) => [issue.code, issue.path])).toEqual([
      ['lint.language', 'translations.de_DE'],
      ['lint.unknown_translation', 'translations.de.gone'],
    ]);
  });
});
