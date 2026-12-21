// The patterns published in the JSON Schema, each with a hand-written checker, so that no regular
// expression ever runs on user input.

export const PATTERNS = {
  id: '^[A-Za-z0-9_-]{1,64}$',
  // `#rrggbb`, or `cmyk(c m y k)` with parts from 0 to 1 in up to four decimals (adr/0130).
  color:
    '^(#[0-9A-Fa-f]{6}|cmyk\\((0|1|0?\\.[0-9]{1,4}|1\\.0{1,4})( (0|1|0?\\.[0-9]{1,4}|1\\.0{1,4})){3}\\))$',
  percent: '^[0-9]{1,3}(\\.[0-9]{1,2})?%$',
  httpsUrl: '^https://',
  pluginType: '^x-[a-z0-9-]+/[a-z0-9-]+$',
  currency: '^[A-Z]{3}$',
  // A redaction label (adr/0216).
  label: '^[a-z0-9-]{1,40}$',
} as const;

const DIGITS = '0123456789';
const LOWER = 'abcdefghijklmnopqrstuvwxyz';
const UPPER = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';

function consistsOf(value: string, alphabet: string, min = 1, max = Infinity): boolean {
  if (value.length < min || value.length > max) return false;
  for (const char of value) if (!alphabet.includes(char)) return false;
  return true;
}

function isPercent(value: string): boolean {
  if (!value.endsWith('%')) return false;
  const [whole = '', fraction, ...rest] = value.slice(0, -1).split('.');
  if (rest.length > 0 || !consistsOf(whole, DIGITS, 1, 3)) return false;
  return fraction === undefined || consistsOf(fraction, DIGITS, 1, 2);
}

/** A CMYK part: 0, 1, 1.0, or a fraction such as 0.25 or .5. */
function isInk(value: string): boolean {
  const [whole = '', fraction, ...rest] = value.split('.');
  if (rest.length > 0) return false;
  if (fraction === undefined) return whole === '0' || whole === '1';
  if (!consistsOf(fraction, DIGITS, 1, 4)) return false;
  return whole === '' || whole === '0' || (whole === '1' && consistsOf(fraction, '0'));
}

function isColor(value: string): boolean {
  if (value.startsWith('#')) return consistsOf(value.slice(1), `${DIGITS}abcdefABCDEF`, 6, 6);
  if (!value.startsWith('cmyk(') || !value.endsWith(')')) return false;
  const parts = value.slice(5, -1).split(' ');
  return parts.length === 4 && parts.every(isInk);
}

function isPluginType(value: string): boolean {
  if (!value.startsWith('x-')) return false;
  const [vendor = '', name = '', ...rest] = value.slice(2).split('/');
  const alphabet = `${LOWER}${DIGITS}-`;
  return rest.length === 0 && consistsOf(vendor, alphabet) && consistsOf(name, alphabet);
}

export const PATTERN_CHECKS: Record<string, (value: string) => boolean> = {
  [PATTERNS.id]: (v) => consistsOf(v, `${UPPER}${LOWER}${DIGITS}_-`, 1, 64),
  [PATTERNS.color]: isColor,
  [PATTERNS.percent]: isPercent,
  [PATTERNS.httpsUrl]: (v) => v.startsWith('https://'),
  [PATTERNS.pluginType]: isPluginType,
  [PATTERNS.label]: (v) => consistsOf(v, `${LOWER}${DIGITS}-`, 1, 40),
  [PATTERNS.currency]: (v) => consistsOf(v, UPPER, 3, 3),
};
