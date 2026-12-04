// A value of the data, or a computed one, as the text a format asks for (adr/0036). Numbers reach
// `Intl` as exact decimal text, never as floating point.
import { Decimal, type Format, type FormatOptions, type Value } from '@pageloom/core';
import { renderError } from '../render/error';

const LOCALE = 'en-US';
const MOST_DECIMALS = 20;

// The settings each format takes besides its name.
const SETTINGS: Partial<Record<FormatOptions['type'], (keyof FormatOptions)[]>> = {
  text: [],
  number: ['locale', 'decimals'],
  integer: ['locale'],
  currency: ['locale', 'currency', 'decimals'],
  percent: ['locale', 'decimals'],
  date: ['locale', 'dateStyle'],
  time: ['locale'],
  dateTime: ['locale', 'dateStyle'],
  join: ['separator'],
};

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

function isCurrency(code: string): boolean {
  return code.length === 3 && [...code].every((char) => char >= 'A' && char <= 'Z');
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

/** A value as text. Nothing is empty text, whatever the format. */
export function formatValue(value: Value, format: Format, path: string): string {
  const options: FormatOptions = typeof format === 'string' ? { type: format } : format;
  const { type, locale = LOCALE, decimals, currency, dateStyle, separator = ', ' } = options;
  const refuse = (detail: string) => renderError('template.format', path, detail);
  const settings = SETTINGS[type];
  if (!settings) throw renderError('render.unsupported', path, `The format "${type}".`);
  const unused = Object.keys(options).find(
    (key) => key !== 'type' && !settings.includes(key as keyof FormatOptions),
  );
  if (unused) throw refuse(`The format "${type}" has no "${unused}".`);
  if (!isSupported(locale)) throw refuse(`The locale "${locale}" is not supported.`);
  if (decimals !== undefined && !(Number.isInteger(decimals) && decimals >= 0)) {
    throw refuse('"decimals" must be a whole number.');
  }
  if (decimals !== undefined && decimals > MOST_DECIMALS) {
    throw refuse(`There are at most ${MOST_DECIMALS} decimals.`);
  }
  if (value === null) return '';

  const wrong = () => renderError('data.type', path);
  const plain = (item: unknown): string => {
    if (item === null) return '';
    if (typeof item === 'string' || typeof item === 'boolean') return String(item);
    if (item instanceof Decimal) return item.toString();
    if (typeof item === 'number') return Decimal.fromNumber(item).toString();
    throw wrong();
  };
  if (type === 'text') return plain(value);
  if (type === 'join') {
    if (!Array.isArray(value)) throw wrong();
    return value.map(plain).join(separator);
  }

  if (type === 'date' || type === 'time' || type === 'dateTime') {
    const found = typeof value === 'string' ? readDate(value) : undefined;
    // A date alone has no time to show.
    if (!found || (type !== 'date' && !found.timed)) throw wrong();
    return new Intl.DateTimeFormat(locale, {
      timeZone: 'UTC',
      ...(type !== 'time' && { dateStyle: dateStyle ?? 'medium' }),
      ...(type !== 'date' && { timeStyle: 'short' }),
    }).format(found.at);
  }

  if (!(value instanceof Decimal)) throw wrong();
  // A number that rounds to nothing has no minus sign.
  const common: Intl.NumberFormatOptions = { signDisplay: 'negative' };
  let wanted: Intl.NumberFormatOptions;
  if (type === 'currency') {
    if (currency === undefined || !isCurrency(currency)) {
      throw refuse('A currency format needs a currency code, such as EUR.');
    }
    wanted = { style: 'currency', currency };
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
  const formatter = new Intl.NumberFormat(locale, { ...common, ...wanted });
  return formatter.format(value.toString() as Intl.StringNumericLiteral);
}
