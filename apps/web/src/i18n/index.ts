// The studio's languages (build item 5.5, adr/0172). English lives in the code beside each key, as
// `t('nav.templates', 'Templates')`; other languages are one JSON catalogue each, loaded before the
// first render. Messages take `{name}` values and ICU-style plurals, `{count, plural, one {# file}
// other {# files}}`. Changing the language reloads the page, so `t` is a plain function.

export const LOCALES = [
  { id: 'en', name: 'English', dir: 'ltr' },
  { id: 'hi', name: 'हिन्दी', dir: 'ltr' },
  { id: 'pt-BR', name: 'Português (Brasil)', dir: 'ltr' },
  { id: 'ar', name: 'العربية', dir: 'rtl' },
] as const;
export type Locale = (typeof LOCALES)[number]['id'];

export const LOCALE_STORAGE_KEY = 'pageloom.locale';

type Catalogue = Record<string, string>;

const CATALOGUES: Record<Exclude<Locale, 'en'>, () => Promise<{ default: Catalogue }>> = {
  hi: () => import('./hi.json'),
  'pt-BR': () => import('./pt-BR.json'),
  ar: () => import('./ar.json'),
};

let current: Locale = 'en';
let catalogue: Catalogue = {};
let plurals = new Intl.PluralRules('en');

const known = (id: string | null | undefined): Locale | null =>
  LOCALES.find((l) => l.id.toLowerCase() === id?.toLowerCase())?.id ?? null;

/** The saved choice, else the browser's first language we have (by language, then base language). */
export function preferredLocale(): Locale {
  const saved = known(globalThis.localStorage?.getItem(LOCALE_STORAGE_KEY));
  if (saved) return saved;
  for (const tag of globalThis.navigator?.languages ?? []) {
    const found = known(tag) ?? known(tag.split('-')[0]);
    if (found) return found;
    if (tag.toLowerCase().startsWith('pt')) return 'pt-BR';
  }
  return 'en';
}

/** Loads the catalogue and sets `lang` and `dir` on the page; call before the first render. */
export async function loadLocale(locale: Locale = preferredLocale()): Promise<void> {
  if (locale !== 'en') {
    try {
      catalogue = (await CATALOGUES[locale]()).default;
    } catch {
      locale = 'en';
      catalogue = {};
    }
  }
  current = locale;
  plurals = new Intl.PluralRules(locale);
  const root = globalThis.document?.documentElement;
  if (root) {
    root.lang = locale;
    root.dir = LOCALES.find((l) => l.id === locale)?.dir ?? 'ltr';
  }
}

/** Saves the choice and reloads the page in that language. */
export function setLocale(locale: Locale): void {
  localStorage.setItem(LOCALE_STORAGE_KEY, locale);
  location.reload();
}

export const locale = (): Locale => current;
export const isRtl = (): boolean => LOCALES.find((l) => l.id === current)?.dir === 'rtl';

export type Values = Record<string, string | number | null>;

/** `one {# file} other {# files}` as a map of choice to text. */
function choices(text: string): Map<string, string> {
  const map = new Map<string, string>();
  let i = 0;
  while (i < text.length) {
    const open = text.indexOf('{', i);
    if (open < 0) break;
    const key = text.slice(i, open).trim();
    let depth = 0;
    let close = open;
    for (; close < text.length; close += 1) {
      if (text[close] === '{') depth += 1;
      else if (text[close] === '}' && --depth === 0) break;
    }
    map.set(key, text.slice(open + 1, close));
    i = close + 1;
  }
  return map;
}

/** Fills `{name}` values and `{name, plural, ...}` choices. Exported for tests. */
export function format(message: string, values: Values = {}, rules = plurals): string {
  let out = '';
  let i = 0;
  while (i < message.length) {
    const open = message.indexOf('{', i);
    if (open < 0) {
      out += message.slice(i);
      break;
    }
    out += message.slice(i, open);
    // The matching brace, counting nested ones.
    let depth = 0;
    let close = open;
    for (; close < message.length; close += 1) {
      if (message[close] === '{') depth += 1;
      else if (message[close] === '}' && --depth === 0) break;
    }
    const body = message.slice(open + 1, close);
    const [name = '', kind, ...rest] = body.split(',');
    const value = values[name.trim()];
    if (kind?.trim() === 'plural' && typeof value === 'number') {
      const options = choices(rest.join(','));
      const chosen =
        options.get(`=${value}`) ?? options.get(rules.select(value)) ?? options.get('other') ?? '';
      out += format(
        chosen.replaceAll('#', new Intl.NumberFormat(current).format(value)),
        values,
        rules,
      );
    } else {
      out += value === undefined ? `{${body}}` : String(value ?? '');
    }
    i = close + 1;
  }
  return out;
}

/** The message `key` in the studio's language; `english` when it has no translation. */
export function t(key: string, english: string, values?: Values): string {
  return format(catalogue[key] ?? english, values);
}
