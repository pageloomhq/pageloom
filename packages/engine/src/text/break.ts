// Where lines may break: the Unicode line breaking algorithm (UAX #14, Unicode 17.0), without
// tailoring. South East Asian scripts need dictionaries and break only where other rules allow.
import { LINE_RANGES, LINE_VALUES } from './line-break-data';
import { decode, find } from './ranges';

/** A place a line may end, before the character at `at`. */
export interface BreakPoint {
  /** UTF-16 offset in the text. */
  at: number;
  /** The line must end here, as after a newline. The end of the text is not forced. */
  forced: boolean;
}

interface Properties {
  cls: string;
  /** Full, wide or half width, as in East Asian text. */
  eastAsian: boolean;
  initial: boolean;
  final: boolean;
  /** A pictograph that has no character yet. */
  pictograph: boolean;
}

const properties: readonly Properties[] = LINE_VALUES.split(' ').map((value) => {
  const [cls = '', marks = ''] = value.split('/');
  return {
    cls,
    eastAsian: marks.includes('E'),
    initial: marks.includes('I'),
    final: marks.includes('F'),
    pictograph: marks.includes('P'),
  };
});
const table = decode(LINE_RANGES);
const LETTER: Properties = {
  cls: 'AL',
  eastAsian: false,
  initial: false,
  final: false,
  pictograph: false,
};

/** A character with the marks and joiners after it, which the rules treat as one (rule LB9). */
interface Unit extends Properties {
  at: number;
  code: number;
}

const set = (classes: string) => new Set(classes.split(' '));

const HARD = set('BK CR LF NL');
const NEVER_COMBINE = set('BK CR LF NL SP ZW');
// What may stand before an initial quotation mark, or after a final one, for LB15a and LB15b.
const OPENING = set('BK CR LF NL OP QU GL SP ZW');
const CLOSING = set('SP GL WJ CL QU CP EX IS SY BK CR LF NL ZW');
const WORD_START = set('BK CR LF NL SP ZW CB GL');
const NO_BREAK_BEFORE_GLUE = set('SP BA HY HH');
const LETTERS = set('AL HL');
const IDEOGRAPHS = set('ID EB EM');
const HANGUL = set('JL JV JT H2 H3');

const DOTTED_CIRCLE = 0x25cc;

interface Text {
  units: Unit[];
  /** For each unit, whether its last character is a zero width joiner. */
  joined: boolean[];
}

function toUnits(text: string): Text {
  const units: Unit[] = [];
  const joined: boolean[] = [];
  let at = 0;
  for (const char of text) {
    const code = char.codePointAt(0) as number;
    const found = find(table, code);
    const own = found === undefined ? LETTER : (properties[found] as Properties);
    const combining = own.cls === 'CM' || own.cls === 'ZWJ';
    const last = units.at(-1);
    if (combining && last && !NEVER_COMBINE.has(last.cls)) {
      joined[units.length - 1] = own.cls === 'ZWJ';
    } else {
      // A mark with nothing to combine with counts as a letter (rule LB10).
      units.push({ ...(combining ? LETTER : own), at, code });
      joined.push(own.cls === 'ZWJ');
    }
    at += char.length;
  }
  return { units, joined };
}

/** What the rules remember of the units before a place. */
interface Before {
  /** The last unit that is not a space, and the one before it. */
  solid: Unit | undefined;
  beforeSolid: Unit | undefined;
  /** The units so far end in a number: a digit, then any signs and separators (rule LB25). */
  number: boolean;
  /** They end in such a number and a closing bracket. */
  closedNumber: boolean;
  /** Regional indicators at the end, in a row. */
  indicators: number;
}

/** Whether a line may end between two units: `a` before and `b` after, at index `i` of `b`. */
function decide(units: readonly Unit[], i: number, joined: boolean, seen: Before) {
  const a = units[i - 1] as Unit;
  const b = units[i] as Unit;
  const [x, y] = [a.cls, b.cls];
  const earlier = units[i - 2];
  const next = units[i + 1];
  const { solid, beforeSolid } = seen;
  const aksara = (unit: Unit | undefined) =>
    unit !== undefined && (unit.cls === 'AK' || unit.cls === 'AS' || unit.code === DOTTED_CIRCLE);

  // LB4 to LB7: hard breaks, spaces and zero width spaces.
  if (x === 'BK' || x === 'LF' || x === 'NL') return 'forced';
  if (x === 'CR') return y === 'LF' ? false : 'forced';
  if (HARD.has(y) || y === 'SP' || y === 'ZW') return false;
  // LB8 and LB8a.
  if (solid?.cls === 'ZW') return true;
  if (joined) return false;
  // LB11 to LB13.
  if (x === 'WJ' || y === 'WJ' || x === 'GL') return false;
  if (y === 'GL' && !NO_BREAK_BEFORE_GLUE.has(x)) return false;
  if (y === 'CL' || y === 'CP' || y === 'EX' || y === 'SY') return false;
  // LB14: after an opening bracket, even past spaces.
  if (solid?.cls === 'OP') return false;
  // LB15a and LB15b: quotation marks that open or close.
  if (solid?.cls === 'QU' && solid.initial && (!beforeSolid || OPENING.has(beforeSolid.cls))) {
    return false;
  }
  if (y === 'QU' && b.final && (!next || CLOSING.has(next.cls))) return false;
  // LB15c and LB15d: a decimal mark.
  if (x === 'SP' && y === 'IS' && next?.cls === 'NU') return true;
  if (y === 'IS') return false;
  // LB16 and LB17.
  if (y === 'NS' && (solid?.cls === 'CL' || solid?.cls === 'CP')) return false;
  if (y === 'B2' && solid?.cls === 'B2') return false;
  // LB18.
  if (x === 'SP') return true;
  // LB19 and LB19a: quotation marks, which East Asian text sets without spaces.
  if (y === 'QU' && !b.initial) return false;
  if (x === 'QU' && !a.final) return false;
  if (y === 'QU' && (!a.eastAsian || !next?.eastAsian)) return false;
  if (x === 'QU' && (!b.eastAsian || !earlier?.eastAsian)) return false;
  // LB20 and LB20a.
  if (x === 'CB' || y === 'CB') return true;
  if ((x === 'HY' || x === 'HH') && LETTERS.has(y) && (!earlier || WORD_START.has(earlier.cls))) {
    return false;
  }
  // LB21 to LB22.
  if (y === 'BA' || y === 'HH' || y === 'HY' || y === 'NS' || x === 'BB') return false;
  if ((x === 'HY' || x === 'HH') && earlier?.cls === 'HL' && y !== 'HL') return false;
  if (x === 'SY' && y === 'HL') return false;
  if (y === 'IN') return false;
  // LB23 to LB24: letters, numbers and their signs.
  if ((LETTERS.has(x) && y === 'NU') || (x === 'NU' && LETTERS.has(y))) return false;
  if ((x === 'PR' && IDEOGRAPHS.has(y)) || (IDEOGRAPHS.has(x) && y === 'PO')) return false;
  if ((x === 'PR' || x === 'PO') && LETTERS.has(y)) return false;
  if (LETTERS.has(x) && (y === 'PR' || y === 'PO')) return false;
  // LB25: inside a number.
  if ((y === 'PO' || y === 'PR') && (seen.number || seen.closedNumber)) return false;
  if (x === 'PO' || x === 'PR') {
    if (y === 'NU') return false;
    const after = units[i + 2];
    if (y === 'OP' && (next?.cls === 'NU' || (next?.cls === 'IS' && after?.cls === 'NU'))) {
      return false;
    }
  }
  if (y === 'NU' && (x === 'HY' || x === 'IS' || seen.number)) return false;
  // LB26 and LB27: Korean syllables.
  if (x === 'JL' && (y === 'JL' || y === 'JV' || y === 'H2' || y === 'H3')) return false;
  if ((x === 'JV' || x === 'H2') && (y === 'JV' || y === 'JT')) return false;
  if ((x === 'JT' || x === 'H3') && y === 'JT') return false;
  if ((HANGUL.has(x) && y === 'PO') || (x === 'PR' && HANGUL.has(y))) return false;
  // LB28 and LB28a: words, and syllables of Brahmic scripts.
  if (LETTERS.has(x) && LETTERS.has(y)) return false;
  if (x === 'AP' && aksara(b)) return false;
  if (aksara(a) && (y === 'VF' || y === 'VI')) return false;
  if (x === 'VI' && aksara(earlier) && (y === 'AK' || b.code === DOTTED_CIRCLE)) return false;
  if (aksara(a) && aksara(b) && next?.cls === 'VF') return false;
  // LB29 and LB30.
  if (x === 'IS' && LETTERS.has(y)) return false;
  if ((LETTERS.has(x) || x === 'NU') && y === 'OP' && !b.eastAsian) return false;
  if (x === 'CP' && !a.eastAsian && (LETTERS.has(y) || y === 'NU')) return false;
  // LB30a and LB30b: flags and skin tones.
  if (x === 'RI' && y === 'RI' && seen.indicators % 2 === 1) return false;
  if (y === 'EM' && (x === 'EB' || a.pictograph)) return false;
  // LB31.
  return true;
}

function remember(seen: Before, unit: Unit, previous: Unit | undefined): Before {
  const { cls } = unit;
  const space = cls === 'SP';
  return {
    solid: space ? seen.solid : unit,
    beforeSolid: space ? seen.beforeSolid : previous,
    number: cls === 'NU' || ((cls === 'SY' || cls === 'IS') && seen.number),
    closedNumber: (cls === 'CL' || cls === 'CP') && seen.number,
    indicators: cls === 'RI' ? seen.indicators + 1 : 0,
  };
}

// Line feed to carriage return, next line, and the line and paragraph separators.
const NEWLINES = new Set([0x0a, 0x0b, 0x0c, 0x0d, 0x85, 0x2028, 0x2029]);

/** A character that ends its line. */
export const isNewline = (code: number): boolean => NEWLINES.has(code);

/** Every place the text may break, in order. A text that is not empty always ends in one. */
export function breakPoints(text: string): BreakPoint[] {
  const { units, joined } = toUnits(text);
  const found: BreakPoint[] = [];
  let seen: Before = {
    solid: undefined,
    beforeSolid: undefined,
    number: false,
    closedNumber: false,
    indicators: 0,
  };
  for (const [i, unit] of units.entries()) {
    if (i > 0) {
      const decision = decide(units, i, joined[i - 1] as boolean, seen);
      if (decision) found.push({ at: unit.at, forced: decision === 'forced' });
    }
    seen = remember(seen, unit, units[i - 1]);
  }
  const last = units.at(-1);
  if (last) found.push({ at: text.length, forced: HARD.has(last.cls) });
  return found;
}
