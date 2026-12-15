// CSS values read by hand: lengths, colours and keywords. No regular expression runs on user input.

/** Points per unit. `em`, `rem` and `%` depend on context and are handled by `length`. */
const UNITS: Record<string, number> = {
  pt: 1,
  px: 0.75,
  pc: 12,
  in: 72,
  cm: 72 / 2.54,
  mm: 72 / 25.4,
  q: 72 / 101.6,
};

/** The font size of the root element, in points (16 px). */
export const ROOT_SIZE = 12;

const isSpace = (char: string) =>
  char === ' ' || char === '\t' || char === '\n' || char === '\r' || char === '\f';

/** Splits a value at spaces outside brackets and quotes. */
export function words(value: string): string[] {
  const out: string[] = [];
  let depth = 0;
  let quote = '';
  let current = '';
  for (const char of value) {
    if (quote) {
      current += char;
      if (char === quote) quote = '';
      continue;
    }
    if (char === '"' || char === "'") quote = char;
    if (char === '(') depth += 1;
    if (char === ')') depth = Math.max(0, depth - 1);
    if (depth === 0 && isSpace(char)) {
      if (current) out.push(current);
      current = '';
    } else current += char;
  }
  if (current) out.push(current);
  return out;
}

/** Splits at commas outside brackets. */
export function commaList(value: string): string[] {
  const out: string[] = [];
  let depth = 0;
  let current = '';
  for (const char of value) {
    if (char === '(') depth += 1;
    if (char === ')') depth = Math.max(0, depth - 1);
    if (char === ',' && depth === 0) {
      out.push(current.trim());
      current = '';
    } else current += char;
  }
  out.push(current.trim());
  return out;
}

/** A number with an optional unit, or undefined. */
export function dimension(value: string): { number: number; unit: string } | undefined {
  let end = 0;
  const text = value.trim().toLowerCase();
  while (end < text.length) {
    const char = text[end] as string;
    if (
      (char >= '0' && char <= '9') ||
      char === '.' ||
      ((char === '-' || char === '+') && end === 0)
    )
      end += 1;
    else break;
  }
  const digits = text.slice(0, end);
  if (digits === '' || digits === '-' || digits === '+' || digits === '.') return undefined;
  const number = Number(digits);
  if (!Number.isFinite(number)) return undefined;
  return { number, unit: text.slice(end) };
}

export interface LengthContext {
  /** The element's font size, for `em`. */
  fontSize: number;
  /** What 100% is, if a percentage is allowed here. */
  percentOf?: number;
}

/** A length in points, or undefined when it is not one we read. */
export function length(value: string, context: LengthContext): number | undefined {
  const found = dimension(value);
  if (!found) return undefined;
  const { number, unit } = found;
  if (unit === '') return number === 0 ? 0 : undefined;
  if (unit === 'em') return number * context.fontSize;
  if (unit === 'rem') return number * ROOT_SIZE;
  if (unit === '%')
    return context.percentOf === undefined ? undefined : (number * context.percentOf) / 100;
  const scale = UNITS[unit];
  return scale === undefined ? undefined : number * scale;
}

const NAMED: Record<string, string> = {
  black: '#000000',
  white: '#ffffff',
  red: '#ff0000',
  green: '#008000',
  blue: '#0000ff',
  gray: '#808080',
  grey: '#808080',
  silver: '#c0c0c0',
  maroon: '#800000',
  navy: '#000080',
  teal: '#008080',
  olive: '#808000',
  purple: '#800080',
  orange: '#ffa500',
  yellow: '#ffff00',
  lime: '#00ff00',
  aqua: '#00ffff',
  fuchsia: '#ff00ff',
  darkgray: '#a9a9a9',
  darkgrey: '#a9a9a9',
  lightgray: '#d3d3d3',
  lightgrey: '#d3d3d3',
  whitesmoke: '#f5f5f5',
  gainsboro: '#dcdcdc',
  dimgray: '#696969',
  dimgrey: '#696969',
};

const HEX = '0123456789abcdef';

const isHex = (text: string) => Array.from(text).every((char) => HEX.includes(char));
const hexByte = (n: number) => {
  const clamped = Math.round(Math.min(255, Math.max(0, n)));
  return (HEX[clamped >> 4] as string) + (HEX[clamped & 15] as string);
};

/** `#rrggbb`, `transparent`, or undefined when not read (alpha other than 0 or 1 is not read). */
export function color(value: string): string | 'transparent' | undefined {
  const text = value.trim().toLowerCase();
  if (text === 'transparent') return 'transparent';
  const named = NAMED[text];
  if (named) return named;
  if (text.startsWith('#')) {
    const hex = text.slice(1);
    if (!isHex(hex)) return undefined;
    if (hex.length === 3 || hex.length === 4) {
      if (hex.length === 4 && hex[3] !== 'f') return hex[3] === '0' ? 'transparent' : undefined;
      return `#${Array.from(hex.slice(0, 3))
        .map((c) => c + c)
        .join('')}`;
    }
    if (hex.length === 6) return `#${hex}`;
    if (hex.length === 8) {
      const alpha = hex.slice(6);
      if (alpha === '00') return 'transparent';
      return alpha === 'ff' ? `#${hex.slice(0, 6)}` : undefined;
    }
    return undefined;
  }
  const open = text.indexOf('(');
  if (!text.endsWith(')') || open < 0) return undefined;
  const name = text.slice(0, open);
  if (name === 'hsl' || name === 'hsla') return hsl(text.slice(open + 1, -1));
  if (name !== 'rgb' && name !== 'rgba') return undefined;
  const inner = text.slice(open + 1, -1);
  const parts = inner.includes(',')
    ? commaList(inner)
    : words(inner.split('/').join(' / ')).filter((p) => p !== '/');
  if (parts.length < 3 || parts.length > 4) return undefined;
  const channels = parts.slice(0, 3).map((part) => {
    const found = dimension(part);
    if (!found) return undefined;
    if (found.unit === '%') return (found.number * 255) / 100;
    return found.unit === '' ? found.number : undefined;
  });
  if (channels.some((c) => c === undefined)) return undefined;
  if (parts.length === 4) {
    const alpha = dimension(parts[3] as string);
    if (!alpha) return undefined;
    const a = alpha.unit === '%' ? alpha.number / 100 : alpha.number;
    if (a === 0) return 'transparent';
    if (a !== 1) return undefined;
  }
  return `#${(channels as number[]).map(hexByte).join('')}`;
}

/** The channels of a colour function, with an optional alpha that must be 0 or 1. */
function channels(inner: string): { parts: string[]; transparent: boolean } | undefined {
  const parts = inner.includes(',')
    ? commaList(inner)
    : words(inner.split('/').join(' / ')).filter((p) => p !== '/');
  if (parts.length < 3 || parts.length > 4) return undefined;
  if (parts.length === 4) {
    const alpha = dimension(parts[3] as string);
    if (!alpha) return undefined;
    const a = alpha.unit === '%' ? alpha.number / 100 : alpha.number;
    if (a === 0) return { parts, transparent: true };
    if (a !== 1) return undefined;
  }
  return { parts: parts.slice(0, 3), transparent: false };
}

function hsl(inner: string): string | 'transparent' | undefined {
  const found = channels(inner);
  if (!found) return undefined;
  if (found.transparent) return 'transparent';
  const [h, sat, light] = found.parts.map((p) => dimension(p));
  if (!h || !sat || !light) return undefined;
  if (h.unit !== '' && h.unit !== 'deg') return undefined;
  if (sat.unit !== '%' || light.unit !== '%') return undefined;
  const hue = (((h.number % 360) + 360) % 360) / 360;
  const s = Math.min(1, Math.max(0, sat.number / 100));
  const l = Math.min(1, Math.max(0, light.number / 100));
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
  const p = 2 * l - q;
  const channel = (t0: number) => {
    const t = t0 < 0 ? t0 + 1 : t0 > 1 ? t0 - 1 : t0;
    if (t < 1 / 6) return p + (q - p) * 6 * t;
    if (t < 1 / 2) return q;
    if (t < 2 / 3) return p + (q - p) * (2 / 3 - t) * 6;
    return p;
  };
  return `#${[hue + 1 / 3, hue, hue - 1 / 3].map((t) => hexByte(Math.round(channel(t) * 255 * 1e6) / 1e6)).join('')}`;
}

/** Expands a 1 to 4 value box shorthand into top, right, bottom, left. */
export function boxSides<T>(values: T[]): [T, T, T, T] | undefined {
  const [a, b = a, c = a, d = b] = values;
  if (values.length < 1 || values.length > 4 || a === undefined) return undefined;
  return [a, b as T, c as T, d as T];
}

/** Collapses runs of white space into one space, as `white-space: normal` does. */
export function collapseSpaces(text: string): string {
  let out = '';
  let space = false;
  for (const char of text) {
    if (isSpace(char)) {
      space = true;
      continue;
    }
    if (space) out += ' ';
    space = false;
    out += char;
  }
  return space ? `${out} ` : out;
}

export { isSpace };
