// Which settings each format takes (adr/0036). The linter and the engine both follow these.
import type { Format, FormatOptions } from './types';

export const MOST_DECIMALS = 20;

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

const isCurrency = (code: string) =>
  code.length === 3 && [...code].every((char) => char >= 'A' && char <= 'Z');

/**
 * What is wrong with a format's settings, if anything. A format the engine does not build yet has
 * nothing to check, and whether the runtime has a locale is known only when rendering.
 */
export function formatProblem(format: Format): string | undefined {
  const options: FormatOptions = typeof format === 'string' ? { type: format } : format;
  const { type, decimals, currency } = options;
  const settings = Object.hasOwn(SETTINGS, type) ? SETTINGS[type] : undefined;
  if (!settings) return undefined;
  const unused = Object.keys(options).find(
    (key) => key !== 'type' && !settings.includes(key as keyof FormatOptions),
  );
  if (unused) return `The format "${type}" has no "${unused}".`;
  if (decimals !== undefined && !(Number.isInteger(decimals) && decimals >= 0)) {
    return '"decimals" must be a whole number.';
  }
  if (decimals !== undefined && decimals > MOST_DECIMALS) {
    return `There are at most ${MOST_DECIMALS} decimals.`;
  }
  // A missing code is left to rendering: the design's examples name none (model.md).
  if (currency !== undefined && !isCurrency(currency)) {
    return 'A currency code is three capital letters, such as EUR.';
  }
  return undefined;
}
