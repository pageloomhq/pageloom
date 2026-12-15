// Header and footer values (spec, section 4): page numbers come from the engine; title, date, URL and
// variables are text, inserted as text and never as HTML.
import type { Fields, FieldValue } from '@pageloom/html';
import type { ResolvedOptions } from './options';

/** Puppeteer's classes and the field each shows. */
const CLASSES = {
  pageNumber: 'page',
  totalPages: 'pages',
  title: 'title',
  date: 'date',
  url: 'url',
  section: 'section',
};

/** `YYYY-MM-DD` and the like, from an ISO date, as written there: no time zone is applied. */
export function formatDate(iso: string, pattern: string): string {
  const digits = (from: number, to: number, fallback: string) => {
    const part = iso.slice(from, to);
    return part.length === to - from && [...part].every((c) => c >= '0' && c <= '9')
      ? part
      : fallback;
  };
  const parts: Record<string, string> = {
    YYYY: digits(0, 4, '0000'),
    MM: digits(5, 7, '01'),
    DD: digits(8, 10, '01'),
    HH: digits(11, 13, '00'),
    mm: digits(14, 16, '00'),
    ss: digits(17, 19, '00'),
  };
  let out = '';
  let at = 0;
  while (at < pattern.length) {
    const token = Object.keys(parts).find((key) => pattern.startsWith(key, at));
    if (token) {
      out += parts[token];
      at += token.length;
    } else {
      out += pattern[at];
      at += 1;
    }
  }
  return out;
}

/** The fields of a print's headers and footers; `missing` collects names with no value. */
export function fieldsOf(options: ResolvedOptions, missing: Set<string>): Fields {
  const { title } = options.metadata;
  const text = (value: string): FieldValue => ({ kind: 'text', text: value });
  return {
    classes: CLASSES,
    value(name) {
      if (name === 'page') return { kind: 'page', format: options.pageNumbers.format };
      if (name === 'pages') return { kind: 'pages', format: options.pageNumbers.format };
      if (name === 'section') return { kind: 'runningTitle', level: 1 };
      if (name === 'title' && title !== undefined) return text(title);
      if (name === 'url' && options.baseUrl !== undefined) return text(options.baseUrl);
      const created = options.output.createdAt;
      if ((name === 'date' || name.startsWith('date:')) && created !== undefined) {
        return text(formatDate(created, name === 'date' ? 'YYYY-MM-DD' : name.slice(5)));
      }
      const variable = Object.hasOwn(options.variables, name) ? options.variables[name] : undefined;
      if (variable !== undefined) return text(variable);
      missing.add(name);
      // Shown as nothing rather than as its name: a value the caller did not give.
      return text('');
    },
  };
}
