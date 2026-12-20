// Templates in more than one language (build item 5.5, adr/0173). A template keeps its own text in
// its blocks; `translations` holds, per language, the runs a paragraph or heading shows instead.
// `translateTemplate` gives the template as one language shows it, before anything is laid out.
import { LIMITS } from '../model/limits';
import type { Block, Run, TemplateDocument } from '../model/types';
import { CommandError } from './error';

// The longest tag BCP 47 asks implementations to accept.
const MOST_TAG = 35;

/** Letters, digits and hyphens, at most 35: what a BCP 47 tag is made of. Checked by code. */
export function isLanguageTag(tag: string): boolean {
  if (tag.length === 0 || tag.length > MOST_TAG || tag.startsWith('-') || tag.endsWith('-'))
    return false;
  return Array.from(tag).every(
    (char) =>
      char === '-' ||
      (char >= '0' && char <= '9') ||
      (char >= 'a' && char <= 'z') ||
      (char >= 'A' && char <= 'Z'),
  );
}

/** The blocks a translation can replace the text of. */
const TRANSLATABLE = new Set(['paragraph', 'heading']);

/** The template's languages: its own first (if named), then those it is translated into. */
export function templateLanguages(template: TemplateDocument): string[] {
  const own = template.language;
  const others = Object.keys(template.translations ?? {}).filter((tag) => tag !== own);
  return own ? [own, ...others] : others;
}

/**
 * The language of `available` to use for `wanted`: the same tag (case aside), else one with the same
 * primary language (`pt` for `pt-BR`, `pt-BR` for `pt`). Undefined when none fits.
 */
export function matchLanguage(available: readonly string[], wanted: string): string | undefined {
  const lower = wanted.toLowerCase();
  const exact = available.find((tag) => tag.toLowerCase() === lower);
  if (exact) return exact;
  const primary = lower.split('-')[0];
  return (
    available.find((tag) => tag.toLowerCase() === primary) ??
    available.find((tag) => tag.toLowerCase().split('-')[0] === primary)
  );
}

export type Translated = {
  template: TemplateDocument;
  /**
   * The language the template is shown in: a translation's tag, the template's own language, or
   * undefined when nothing was asked or the template names no language.
   */
  language: string | undefined;
  /** Asked for a language the template has no text in; its own text is used. */
  unavailable: boolean;
};

/** The template as `wanted` shows it. Without `wanted`, or for its own language, it is unchanged. */
export function translateTemplate(
  template: TemplateDocument,
  wanted: string | undefined,
): Translated {
  const own = template.language;
  if (wanted === undefined) return { template, language: own, unavailable: false };
  const translations = template.translations ?? {};
  const keep = { template, language: own, unavailable: false };
  if (own !== undefined && own.toLowerCase() === wanted.toLowerCase()) return keep;
  const tag = matchLanguage(Object.keys(translations), wanted);
  if (tag === undefined) {
    const ownFits = own !== undefined && matchLanguage([own], wanted) !== undefined;
    return { ...keep, unavailable: !ownFits };
  }
  const texts = translations[tag] ?? {};
  const swap = (block: Block): Block => {
    const runs = TRANSLATABLE.has(block.t) ? texts[block.id] : undefined;
    const inner = mapChildren(block, swap);
    return runs ? ({ ...inner, runs } as Block) : inner;
  };
  const sections = template.sections.map((section) => mapContainer(section, swap));
  const components = template.components
    ? Object.fromEntries(
        Object.entries(template.components).map(([name, blocks]) => [name, blocks.map(swap)]),
      )
    : undefined;
  return {
    template: {
      ...template,
      sections,
      ...(components ? { components } : {}),
      language: tag,
    } as TemplateDocument,
    language: tag,
    unavailable: false,
  };
}

/** Applies `swap` to every block array anywhere inside a value (not into runs). */
function mapContainer<T>(value: T, swap: (block: Block) => Block): T {
  if (Array.isArray(value)) {
    return value.map((item) =>
      isBlock(item) ? swap(item) : mapContainer(item, swap),
    ) as unknown as T;
  }
  if (value === null || typeof value !== 'object') return value;
  const out: Record<string, unknown> = {};
  for (const [key, child] of Object.entries(value)) {
    out[key] = key === 'runs' || key === 'meta' ? child : mapContainer(child, swap);
  }
  return out as T;
}

const mapChildren = (block: Block, swap: (block: Block) => Block): Block =>
  mapContainer(block, swap);

const isBlock = (value: unknown): value is Block =>
  value !== null &&
  typeof value === 'object' &&
  !Array.isArray(value) &&
  typeof (value as { t?: unknown }).t === 'string' &&
  typeof (value as { id?: unknown }).id === 'string';

// Commands (the studio's Translations panel).

export type TemplateLanguageArgs = {
  /** The language of the template's own text; `null` removes it. */
  language?: string | null;
  /** The data path that picks the language; `null` removes it. */
  languageFrom?: string | null;
};

export function setTemplateLanguage(
  template: TemplateDocument,
  args: TemplateLanguageArgs,
): TemplateDocument {
  const next = { ...template } as TemplateDocument & Record<string, unknown>;
  if (args.language !== undefined) {
    if (args.language === null) delete next.language;
    else {
      if (!isLanguageTag(args.language))
        throw new CommandError('command.invalid_value', { language: args.language });
      next.language = args.language;
    }
  }
  if (args.languageFrom !== undefined) {
    if (args.languageFrom === null || args.languageFrom.trim() === '') delete next.languageFrom;
    else next.languageFrom = args.languageFrom.trim();
  }
  return next;
}

/** Adds a language with no texts yet; nothing changes if it is there already. */
export function addLanguage(
  template: TemplateDocument,
  args: { language: string },
): TemplateDocument {
  const { language } = args;
  if (!isLanguageTag(language) || language === template.language)
    throw new CommandError('command.invalid_value', { language });
  const translations = template.translations ?? {};
  if (matchLanguage(Object.keys(translations), language) === language) return template;
  if (Object.keys(translations).length >= LIMITS.languages)
    throw new CommandError('command.invalid_value', { language, problem: 'too many languages' });
  return { ...template, translations: { ...translations, [language]: {} } };
}

export function removeLanguage(
  template: TemplateDocument,
  args: { language: string },
): TemplateDocument {
  const translations = { ...(template.translations ?? {}) };
  if (!(args.language in translations)) return template;
  delete translations[args.language];
  const next = { ...template, translations } as TemplateDocument & Record<string, unknown>;
  if (Object.keys(translations).length === 0) delete next.translations;
  return next;
}

/** Sets a paragraph's or heading's text in a language; `null` or no runs removes it. */
export function setTranslation(
  template: TemplateDocument,
  args: { language: string; id: string; runs: Run[] | null },
): TemplateDocument {
  const { language, id } = args;
  if (!isLanguageTag(language) || language === template.language)
    throw new CommandError('command.invalid_value', { language });
  if (!translatableIds(template).has(id)) throw new CommandError('command.unknown_target', { id });
  const translations = template.translations ?? {};
  const texts = { ...(translations[language] ?? {}) };
  if (!args.runs || args.runs.length === 0) delete texts[id];
  else texts[id] = args.runs;
  if (!(language in translations) && Object.keys(translations).length >= LIMITS.languages)
    throw new CommandError('command.invalid_value', { language, problem: 'too many languages' });
  return { ...template, translations: { ...translations, [language]: texts } };
}

/** The paragraphs and headings in the sections and components, in document order, with their own runs. */
export function translatableTexts(template: TemplateDocument): { id: string; runs: Run[] }[] {
  const found: { id: string; runs: Run[] }[] = [];
  const visit = (value: unknown): void => {
    if (Array.isArray(value)) {
      for (const item of value) visit(item);
      return;
    }
    if (value === null || typeof value !== 'object') return;
    if (isBlock(value) && TRANSLATABLE.has(value.t))
      found.push({ id: value.id, runs: (value as { runs?: Run[] }).runs ?? [] });
    for (const [key, child] of Object.entries(value))
      if (key !== 'runs' && key !== 'meta') visit(child);
  };
  visit(template.sections);
  visit(template.components);
  return found;
}

/** The IDs of the paragraphs and headings a translation can name. */
export const translatableIds = (template: TemplateDocument): Set<string> =>
  new Set(translatableTexts(template).map(({ id }) => id));
