// Dates and numbers in the studio's language (adr/0172).
import { locale } from '../i18n';

let relativeFormat: Intl.RelativeTimeFormat | null = null;
const relative = () => {
  relativeFormat ??= new Intl.RelativeTimeFormat(locale(), { numeric: 'auto' });
  return relativeFormat;
};
const STEPS: [Intl.RelativeTimeFormatUnit, number][] = [
  ['second', 60],
  ['minute', 60],
  ['hour', 24],
  ['day', 7],
  ['week', 4.35],
  ['month', 12],
  ['year', Number.POSITIVE_INFINITY],
];

/** "2 hours ago", "yesterday", "in 3 days". */
export function timeAgo(when: string | Date, now = Date.now()): string {
  let amount = (new Date(when).getTime() - now) / 1000;
  for (const [unit, size] of STEPS) {
    if (Math.abs(amount) < size) return relative().format(Math.round(amount), unit);
    amount /= size;
  }
  return relative().format(Math.round(amount), 'year');
}

export const dateTime = (when: string | Date) =>
  new Date(when).toLocaleString(locale(), { dateStyle: 'medium', timeStyle: 'short' });

export const number = (value: number) => value.toLocaleString(locale());

/** The folders a list of templates uses, with every parent, sorted: `Finance`, `Finance/Invoices`. */
export function folderTree(folders: readonly string[]): string[] {
  const all = new Set<string>();
  for (const folder of folders) {
    const parts = folder.split('/').filter(Boolean);
    for (let i = 1; i <= parts.length; i += 1) all.add(parts.slice(0, i).join('/'));
  }
  return [...all].sort((a, b) => a.localeCompare(b));
}

/** Splits "a, b ,c" into tags, lower case, each once. */
export function parseTags(text: string): string[] {
  return [
    ...new Set(
      text
        .split(',')
        .map((tag) => tag.trim().toLowerCase())
        .filter(Boolean),
    ),
  ];
}
