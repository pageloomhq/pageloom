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
  if (name === 'device-cmyk') return deviceCmyk(text.slice(open + 1, -1));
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

export interface Gradient {
  /** Degrees clockwise from the top: 180 runs downwards. */
  angle: number;
  stops: { at: number; color: string }[];
}

const ANGLE_UNITS: Record<string, number> = { deg: 1, grad: 0.9, rad: 180 / Math.PI, turn: 360 };
const SIDE_ANGLES: Record<string, number> = { top: 0, right: 90, bottom: 180, left: 270 };

/**
 * `linear-gradient(...)` as an angle and stops placed from 0 to 1. Stops without a place are spread
 * between their neighbours, as in CSS. A corner (`to top right`) needs the box's shape, so it is
 * taken as the diagonal of a square and `corner` says so. Undefined when the value is not one.
 */
export function linearGradient(value: string): { gradient: Gradient; corner: boolean } | undefined {
  const text = value.trim().toLowerCase();
  if (!text.startsWith('linear-gradient(') || !text.endsWith(')')) return undefined;
  const args = commaList(text.slice('linear-gradient('.length, -1));
  let angle = 180;
  let corner = false;
  const first = words(args[0] ?? '');
  if (first[0] === 'to') {
    const sides = first.slice(1);
    const known = sides.map((side) => SIDE_ANGLES[side]);
    if (sides.length < 1 || sides.length > 2 || known.some((a) => a === undefined))
      return undefined;
    if (sides.length === 1) angle = known[0] as number;
    else {
      const vertical = sides.includes('top') ? 0 : 180;
      const horizontal = sides.includes('right') ? 90 : 270;
      if (!sides.includes('top') && !sides.includes('bottom')) return undefined;
      angle = vertical === 0 ? (horizontal === 90 ? 45 : 315) : horizontal === 90 ? 135 : 225;
      corner = true;
    }
    args.shift();
  } else {
    const found = dimension(args[0] ?? '');
    const unit = found ? ANGLE_UNITS[found.unit] : undefined;
    if (found && unit !== undefined) {
      angle = found.number * unit;
      args.shift();
    }
  }
  if (args.length < 2 || args.length > 64) return undefined;
  const raw: { at?: number; color: string }[] = [];
  for (const arg of args) {
    const [c, place, extra] = words(arg);
    const found = color(c ?? '');
    if (!found || found === 'transparent' || extra !== undefined) return undefined;
    let at: number | undefined;
    if (place !== undefined) {
      if (!place.endsWith('%')) return undefined;
      const n = Number(place.slice(0, -1));
      if (!Number.isFinite(n)) return undefined;
      at = Math.min(1, Math.max(0, n / 100));
    }
    raw.push({ color: found, ...(at !== undefined && { at }) });
  }
  // The first and last default to the ends; a place before an earlier one moves up to it.
  if (raw[0] && raw[0].at === undefined) raw[0].at = 0;
  const last = raw[raw.length - 1];
  if (last && last.at === undefined) last.at = 1;
  let previous = 0;
  for (const stop of raw)
    if (stop.at !== undefined) previous = stop.at = Math.max(stop.at, previous);
  for (let i = 0; i < raw.length; i++) {
    if (raw[i]?.at !== undefined) continue;
    let j = i;
    while (raw[j]?.at === undefined) j++;
    const from = raw[i - 1]?.at as number;
    const to = raw[j]?.at as number;
    for (let k = i; k < j; k++) {
      (raw[k] as { at?: number }).at = from + ((to - from) * (k - i + 1)) / (j - i + 1);
    }
    i = j;
  }
  const round = (n: number) => Math.round(n * 10000) / 10000;
  return {
    gradient: {
      angle: round(((angle % 360) + 360) % 360),
      stops: raw.map((stop) => ({ at: round(stop.at as number), color: stop.color })),
    },
    corner,
  };
}

/**
 * `device-cmyk(c m y k)` (CSS Color 5), each a number from 0 to 1 or a percentage, as `cmyk(…)`, which
 * stays CMYK in the PDF (adr/0130). Only an opaque or fully clear alpha is read.
 */
function deviceCmyk(inner: string): string | 'transparent' | undefined {
  const parts = inner.includes(',')
    ? commaList(inner)
    : words(inner.split('/').join(' / ')).filter((p) => p !== '/');
  if (parts.length < 4 || parts.length > 5) return undefined;
  const inks = parts.slice(0, 4).map((part) => {
    const found = dimension(part);
    if (!found || (found.unit !== '' && found.unit !== '%')) return undefined;
    const value = found.unit === '%' ? found.number / 100 : found.number;
    return Math.min(1, Math.max(0, value));
  });
  if (inks.some((ink) => ink === undefined)) return undefined;
  if (parts.length === 5) {
    const alpha = dimension(parts[4] as string);
    const value = alpha && (alpha.unit === '%' ? alpha.number / 100 : alpha.number);
    if (value === 0) return 'transparent';
    if (value !== 1) return undefined;
  }
  const text = (ink: number) => String(Math.round(ink * 10000) / 10000);
  return `cmyk(${(inks as number[]).map(text).join(' ')})`;
}
