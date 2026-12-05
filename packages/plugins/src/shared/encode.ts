// Modules from bwip-js, worked out once for each value of a document (adr/0045).
import * as library from '@bwip-js/generic';
import { type PreparedResources, renderError } from '@pageloom/engine';
import { type Modules, toModules } from './symbol';

interface Matrix {
  pixs?: number[];
  pixx?: number;
  pixy?: number;
}

/** Bars of a linear code: widths of bars and spaces in turn, from a bar. */
interface Linear {
  sbs?: number[];
  /** The height of each bar, and how far it stands above the foot of the code, in inches. */
  bhs?: number[];
  bbs?: number[];
  /** The readable text, as pieces. */
  txt?: [string, ...unknown[]][];
}

// The package's types leave out its default export. The export named `raw` is not this function
// but an encoder of that name.
type Options = Record<string, string | boolean>;
const bwip = (library as unknown as { default: { raw(options: Options): (Matrix & Linear)[] } })
  .default;

/** A kind of code. */
export interface Symbology {
  /** What bwip-js calls it. */
  bcid: string;
  name: string;
  /**
   * Bars instead of modules. `text` says what is printed under them: the encoder's digits, with the
   * check digit it added, or the value itself. `heights` bars differ in height and have none.
   */
  linear?: { text: 'digits' | 'value' } | 'heights';
  /** The empty modules a reader needs around it; beside bars, on each side. */
  quiet: number;
  options?: Record<string, string>;
  /** The most bytes of UTF-8 taken, where a value takes longer than the limits allow for. */
  mostBytes?: number;
  /** Why a value is refused before encoding, if the encoder would not refuse it. */
  refuses?(value: string): string | undefined;
  /** What the encoder is given for a value, where that is not the value itself. */
  encodes?(value: string): string;
}

/** Why the library refused a value. Its message may repeat the value, so only its kind is read. */
function reason(error: unknown, { name }: Symbology): string {
  const message = error instanceof Error ? error.message : '';
  // First, as one field of a GS1 string being too long does not make the whole value so.
  if (message.includes('bwipp.GS1')) {
    const such = 'such as "(01)09521234543213"';
    return `It is not a GS1 element string, ${such}: check its identifiers, digits and lengths.`;
  }
  if (/(TooLong|TooMuchData|NoValidSymbol)/i.test(message)) {
    return `The value is too long for this code (${name}).`;
  }
  if (/BadCheckDigit/i.test(message)) return 'Its check digit is wrong.';
  if (/BadLength/i.test(message)) return `It is not as long as this code takes (${name}).`;
  if (/BadStartStop/i.test(message)) return 'It starts and ends with A, B, C or D.';
  if (/BadCharacter/i.test(message)) {
    return `This code cannot hold some of its characters (${name}).`;
  }
  return 'It cannot be encoded.';
}

const beyondAscii = (text: string) => {
  for (let i = 0; i < text.length; i++) if (text.charCodeAt(i) > 127) return true;
  return false;
};

/**
 * What the encoder is asked to hold. Text beyond ASCII is stored as UTF-8 and marked so (ECI 26),
 * as a reader may otherwise take it for another character set. The mark is written as a command,
 * so a `^` of the value is then written twice. GS1 strings and linear codes hold ASCII only.
 */
function asked({ bcid, linear }: Symbology, value: string): Options {
  if (linear || bcid === 'gs1datamatrix' || !beyondAscii(value)) return { text: value };
  return { text: `^ECI000026${value.replaceAll('^', '^^')}`, parsefnc: true };
}

function encode(symbology: Symbology, value: string, blockId: string): Matrix & Linear {
  const { bcid, options, linear } = symbology;
  let said = 'It cannot be encoded.';
  try {
    const digits = typeof linear === 'object' && linear.text === 'digits';
    const [symbol] = bwip.raw({
      ...options,
      ...asked(symbology, symbology.encodes?.(value) ?? value),
      ...(digits && { includetext: true }),
      bcid,
    });
    if (symbol) return symbol;
  } catch (error) {
    said = reason(error, symbology);
  }
  throw renderError('render.symbol', blockId, said);
}

// A document's resources are its own, so this goes when the document does.
const cached = new WeakMap<PreparedResources, Map<string, unknown>>();

function once<T>(document: PreparedResources, key: string, make: () => T): T {
  let values = cached.get(document);
  if (!values) {
    values = new Map();
    cached.set(document, values);
  }
  let made = values.get(key) as T | undefined;
  if (made === undefined) {
    made = make();
    values.set(key, made);
  }
  return made;
}

export function encodeModules(
  document: PreparedResources,
  symbology: Symbology,
  value: string,
  blockId: string,
): Modules {
  // No symbology's name holds a space, so no two keys can meet.
  return once(document, `${symbology.bcid} ${value}`, () => {
    const { pixs, pixx, pixy } = encode(symbology, value, blockId);
    if (!pixs || !pixx || !pixy) {
      throw renderError('render.symbol', blockId, 'It cannot be encoded.');
    }
    // The cells hold each row once; `pixy` counts how high they all stand.
    const rows = pixs.length / pixx;
    const tall = pixy / rows;
    if (!Number.isInteger(rows) || !Number.isInteger(tall)) {
      throw renderError('render.symbol', blockId, 'Its modules are not square.');
    }
    return toModules(pixs, pixx, rows, tall);
  });
}

export interface Bars {
  /** The bars as rectangles. Those of equal height are one unit high, whatever that comes to. */
  modules: Modules;
  /** The encoder's own readable digits, where it was asked for them. */
  digits: string;
}

// Japan Post's measures at its usual 10 pt size, from its manual: bars 0.6 mm wide at centres
// 1.2 mm apart. A full bar is three such units high, a half bar two and the tracker one. The
// encoder's own heights do not keep to these, so only which way each bar reaches is taken.
const UNIT = (1.2 / 25.4) * 72;

function stateBars(bhs: readonly number[], bbs: readonly number[]): Modules {
  const runs: number[] = [];
  for (const [i, height] of bhs.entries()) {
    // In inches from the foot, where a bar that reaches the top ends at 0.175.
    const down = bbs[i] === 0;
    const up = (bbs[i] ?? 0) + height > 0.15;
    const top = up ? 0 : UNIT;
    runs.push(i * UNIT, top, UNIT / 2, (down ? 3 : 2) * UNIT - top);
  }
  return { across: (bhs.length - 0.5) * UNIT, down: 3 * UNIT, runs };
}

/** The bars of widths in turn with spaces, each one unit high. */
function widthBars(sbs: readonly number[]): Modules {
  const runs: number[] = [];
  let x = 0;
  for (const [i, width] of sbs.entries()) {
    if (i % 2 === 0) runs.push(x, 0, width, 1);
    x += width;
  }
  return { across: x, down: 1, runs };
}

export function encodeBars(
  document: PreparedResources,
  symbology: Symbology,
  value: string,
  blockId: string,
): Bars {
  return once(document, `${symbology.bcid} ${value}`, () => {
    const { sbs, bhs, bbs, txt = [] } = encode(symbology, value, blockId);
    const differ = symbology.linear === 'heights';
    if (!sbs || (differ && !(bhs && bbs))) {
      throw renderError('render.symbol', blockId, 'It cannot be encoded.');
    }
    const modules = differ ? stateBars(bhs ?? [], bbs ?? []) : widthBars(sbs);
    return { modules, digits: txt.map(([piece]) => piece).join('') };
  });
}
