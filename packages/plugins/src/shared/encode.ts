// Modules from bwip-js, worked out once for each value of a document (adr/0045).
import * as library from '@bwip-js/generic';
import { type PreparedResources, renderError } from '@pageloom/engine';
import { type Modules, toModules } from './symbol';

interface Matrix {
  pixs?: number[];
  pixx?: number;
  pixy?: number;
}

// The package's types leave out its default export. The export named `raw` is not this function
// but an encoder of that name.
type Options = Record<string, string | boolean>;
const bwip = (library as unknown as { default: { raw(options: Options): Matrix[] } }).default;

/** A kind of code made of modules. */
export interface Symbology {
  /** What bwip-js calls it. */
  bcid: 'qrcode' | 'datamatrix' | 'gs1datamatrix' | 'pdf417' | 'azteccode';
  name: string;
  /** The empty modules a reader needs around it. */
  quiet: number;
  options?: Record<string, string>;
  /** The most bytes of UTF-8 taken, where a value takes longer than the limits allow for. */
  mostBytes?: number;
  /** Why a value is refused before encoding, if the encoder would not refuse it. */
  refuses?(value: string): string | undefined;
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
    return `The value is too long for a ${name} code.`;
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
 * so a `^` of the value is then written twice. GS1 strings hold ASCII only.
 */
function asked({ bcid }: Symbology, value: string): Record<string, string | boolean> {
  if (bcid === 'gs1datamatrix' || !beyondAscii(value)) return { text: value };
  return { text: `^ECI000026${value.replaceAll('^', '^^')}`, parsefnc: true };
}

// A document's resources are its own, so this goes when the document does.
const encoded = new WeakMap<PreparedResources, Map<string, Modules>>();

export function encodeModules(
  document: PreparedResources,
  symbology: Symbology,
  value: string,
  blockId: string,
): Modules {
  let values = encoded.get(document);
  if (!values) {
    values = new Map();
    encoded.set(document, values);
  }
  const { bcid, options } = symbology;
  // No symbology's name holds a space, so no two keys can meet.
  const key = `${bcid} ${value}`;
  let modules = values.get(key);
  if (!modules) {
    let symbol: Matrix | undefined;
    let said = 'It cannot be encoded.';
    try {
      [symbol] = bwip.raw({ ...options, ...asked(symbology, value), bcid });
    } catch (error) {
      said = reason(error, symbology);
    }
    const { pixs, pixx, pixy } = symbol ?? {};
    if (!pixs || !pixx || !pixy) throw renderError('render.symbol', blockId, said);
    // The cells hold each row once; `pixy` counts how high they all stand.
    const rows = pixs.length / pixx;
    const tall = pixy / rows;
    if (!Number.isInteger(rows) || !Number.isInteger(tall)) {
      throw renderError('render.symbol', blockId, 'Its modules are not square.');
    }
    modules = toModules(pixs, pixx, rows, tall);
    values.set(key, modules);
  }
  return modules;
}
