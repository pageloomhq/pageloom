// A value of the data, or a computed one, as the text a format asks for (adr/0036). Numbers reach
// `Intl` as exact decimal text, never as floating point.
import {
  Decimal,
  type Format,
  type FormatOptions,
  formatProblem,
  MOST_DECIMALS,
  type Value,
} from '@pageloom/core';
import { renderError } from '../render/error';

const LOCALE = 'en-US';
/** The most characters a formatted value may have. */
export const MOST_CHARACTERS = 100_000;
// Characters of a list joined for each step of work.
const CHARACTERS_A_STEP = 10;

/** What formatting shares over a document. */
export interface Formatting {
  /** Formatters already made, which are costly to make, by their settings. */
  formatters: Map<string, Intl.NumberFormat | Intl.DateTimeFormat>;
  /** Counts work against the document's budget. */
  spend(steps: number): void;
}

const standalone = (): Formatting => ({ formatters: new Map(), spend: () => {} });

const isDigit = (char = '') => char >= '0' && char <= '9';

/** The numbers of `text` where `shape` has `0`, if the rest of it is as in `shape`. */
function fields(text: string, shape: string): number[] | undefined {
  if (text.length !== shape.length) return undefined;
  const found: string[] = [''];
  for (const [i, wanted] of [...shape].entries()) {
    const char = text[i] as string;
    if (wanted !== '0') {
      if (char !== wanted) return undefined;
      found.push('');
    } else if (isDigit(char)) found[found.length - 1] += char;
    else return undefined;
  }
  return found.map(Number);
}

/** Whether the end of a time is a zone: nothing, `Z`, or `+05:30` and the like. */
function isZone(text: string): boolean {
  if (text === '' || text === 'Z') return true;
  const sign = text[0] === '+' || text[0] === '-';
  const [hours = 99, minutes = 99] = (sign && fields(text.slice(1), '00:00')) || [];
  return hours < 24 && minutes < 60;
}

/**
 * An ISO 8601 date, with or without a time, as the clock it was written with: an offset is checked
 * and not applied, so that no date moves to another day.
 */
function readDate(text: string): { at: Date; timed: boolean } | undefined {
  const [year, month, day] = fields(text.slice(0, 10), '0000-00-00') ?? [];
  if (year === undefined || month === undefined || day === undefined) return undefined;
  const at = new Date(0);
  at.setUTCFullYear(year, month - 1, day);
  // A day the month does not have runs on into the next.
  if (year === 0 || at.getUTCMonth() !== month - 1 || at.getUTCDate() !== day) return undefined;
  if (text.length === 10) return { at, timed: false };

  if (text[10] !== 'T') return undefined;
  const [hour, minute] = fields(text.slice(11, 16), '00:00') ?? [];
  if (hour === undefined || minute === undefined || hour > 23 || minute > 59) return undefined;
  let end = 16;
  if (text[end] === ':') {
    const [second] = fields(text.slice(end + 1, end + 3), '00') ?? [];
    if (second === undefined || second > 59) return undefined;
    end += 3;
    if (text[end] === '.' && isDigit(text[end + 1])) {
      for (end++; isDigit(text[end]); end++);
    }
  }
  if (!isZone(text.slice(end))) return undefined;
  at.setUTCHours(hour, minute);
  return { at, timed: true };
}

/** Whether `Intl` has the locale itself, and would not fall back to the host's. */
export function isSupported(locale: string): boolean {
  try {
    return (
      Intl.DateTimeFormat.supportedLocalesOf([locale]).length > 0 &&
      Intl.NumberFormat.supportedLocalesOf([locale]).length > 0
    );
  } catch (error) {
    // Not a language tag.
    if (error instanceof RangeError) return false;
    throw error;
  }
}

/**
 * Reports a format that cannot work, whatever the data holds: settings it does not take, or a
 * locale the runtime does not have.
 */
export function checkFormat(format: Format, path: string): FormatOptions {
  const options: FormatOptions = typeof format === 'string' ? { type: format } : format;
  const problem =
    formatProblem(options) ??
    (options.type === 'currency' && options.currency === undefined
      ? 'A currency format needs a currency code, such as EUR.'
      : undefined);
  if (problem) throw renderError('template.format', path, problem);
  const { locale = LOCALE } = options;
  if (!isSupported(locale)) {
    throw renderError('template.format', path, `The locale "${locale}" is not supported.`);
  }
  return options;
}

const NAMES = new Set([
  'text',
  'number',
  'integer',
  'currency',
  'percent',
  'date',
  'time',
  'dateTime',
  'join',
]);

/** A value as text. Nothing is empty text, whatever the format. */
export function formatValue(
  value: Value,
  format: Format,
  path: string,
  { formatters, spend }: Formatting = standalone(),
): string {
  const options: FormatOptions = typeof format === 'string' ? { type: format } : format;
  const { type, locale = LOCALE, decimals, currency, dateStyle, separator = ', ' } = options;
  if (!NAMES.has(type)) throw renderError('render.unsupported', path, `The format "${type}".`);
  // A locale is looked up only until its first formatter is made.
  const key = JSON.stringify([type, locale, decimals, currency, dateStyle]);
  if (!formatters.has(key)) checkFormat(options, path);
  else if (formatProblem(options)) checkFormat(options, path);
  if (value === null) return '';

  const formatter = <T extends Intl.NumberFormat | Intl.DateTimeFormat>(make: () => T): T => {
    let found = formatters.get(key) as T | undefined;
    if (!found) {
      found = make();
      formatters.set(key, found);
    }
    return found;
  };
  const wrong = () => renderError('data.type', path);
  const tooLong = () => renderError('data.too_long', path);
  const plain = (item: unknown): string => {
    if (item === null) return '';
    if (typeof item === 'string' || typeof item === 'boolean') return String(item);
    if (item instanceof Decimal) return item.toString();
    if (typeof item === 'number') return Decimal.fromNumber(item).toString();
    throw wrong();
  };
  const bounded = (text: string) => {
    if (text.length > MOST_CHARACTERS) throw tooLong();
    return text;
  };
  if (type === 'text') return bounded(plain(value));
  if (type === 'join') {
    if (!Array.isArray(value)) throw wrong();
    spend(value.length);
    // The length is counted before anything that long is built.
    let length = 0;
    const parts = value.map((item, i) => {
      const part = plain(item);
      length += part.length + (i > 0 ? separator.length : 0);
      if (length > MOST_CHARACTERS) throw tooLong();
      return part;
    });
    spend(Math.ceil(length / CHARACTERS_A_STEP));
    return parts.join(separator);
  }

  if (type === 'date' || type === 'time' || type === 'dateTime') {
    const found = typeof value === 'string' ? readDate(value) : undefined;
    // A date alone has no time to show.
    if (!found || (type !== 'date' && !found.timed)) throw wrong();
    const make = () =>
      new Intl.DateTimeFormat(locale, {
        timeZone: 'UTC',
        ...(type !== 'time' && { dateStyle: dateStyle ?? 'medium' }),
        ...(type !== 'date' && { timeStyle: 'short' }),
      });
    return formatter(make).format(found.at);
  }

  if (!(value instanceof Decimal)) throw wrong();
  const make = () => {
    let wanted: Intl.NumberFormatOptions;
    if (type === 'currency') {
      wanted = { style: 'currency', currency: currency as string };
    } else if (type === 'percent') {
      // Every place the number has, unless a count of them is asked for.
      wanted = { style: 'percent', maximumFractionDigits: MOST_DECIMALS - 2 };
    } else {
      wanted = { maximumFractionDigits: type === 'integer' ? 0 : MOST_DECIMALS };
    }
    if (decimals !== undefined) {
      wanted.minimumFractionDigits = decimals;
      wanted.maximumFractionDigits = decimals;
    }
    // A number that rounds to nothing has no minus sign.
    return new Intl.NumberFormat(locale, { signDisplay: 'negative', ...wanted });
  };
  return formatter(make).format(value.toString() as Intl.StringNumericLiteral);
}
