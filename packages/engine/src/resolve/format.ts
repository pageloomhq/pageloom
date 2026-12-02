// Dates and times as text, through `Intl` within the limits of adr/0028: nothing comes from the
// host, and times are always short, which names no time zone.
import type { Format } from '@pageloom/core';
import { renderError } from '../render/error';

const LOCALE = 'en-US';
const TIME_ZONE = 'UTC';

const KINDS = new Set(['date', 'time', 'dateTime']);
const SETTINGS = new Set(['type', 'locale', 'dateStyle']);

/** Whether `Intl` has the locale itself, and would not fall back to the host's. */
function isSupported(locale: string): boolean {
  try {
    return Intl.DateTimeFormat.supportedLocalesOf([locale]).length > 0;
  } catch (error) {
    // Not a language tag.
    if (error instanceof RangeError) return false;
    throw error;
  }
}

/** A moment as the text a `now` run asks for. */
export function formatTime(
  at: Date,
  format: Format,
  timeZone: string = TIME_ZONE,
  path: string,
): string {
  const options = typeof format === 'string' ? { type: format } : format;
  const { type, locale = LOCALE, dateStyle } = options;
  const refuse = (detail: string) => renderError('template.format', path, detail);
  if (!KINDS.has(type)) throw refuse(`"${type}" is not a date or a time.`);
  const unused = Object.keys(options).find((key) => !SETTINGS.has(key));
  if (unused) throw refuse(`A date or a time has no "${unused}".`);
  if (type === 'time' && dateStyle) throw refuse('A time has no "dateStyle".');
  if (!isSupported(locale)) throw refuse(`The locale "${locale}" is not supported.`);

  let formatter: Intl.DateTimeFormat;
  try {
    formatter = new Intl.DateTimeFormat(locale, {
      timeZone,
      ...(type !== 'time' && { dateStyle: dateStyle ?? 'medium' }),
      ...(type !== 'date' && { timeStyle: 'short' }),
    });
  } catch (error) {
    if (error instanceof RangeError) throw refuse(`The time zone "${timeZone}" is not known.`);
    throw error;
  }
  return formatter.format(at);
}
