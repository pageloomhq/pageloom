// QR modules from bwip-js, worked out once for each value of a document (adr/0045).
import * as library from '@bwip-js/generic';
import { type PreparedResources, renderError } from '@pageloom/engine';
import { type Modules, toModules } from '../shared/symbol';

interface Matrix {
  pixs?: number[];
  pixx?: number;
  pixy?: number;
}

// The package's types leave out its default export. The export named `raw` is not this function
// but an encoder of that name.
const bwip = (library as unknown as { default: { raw(options: Record<string, string>): Matrix[] } })
  .default;

// A document's resources are its own, so this goes when the document does.
const encoded = new WeakMap<PreparedResources, Map<string, Modules>>();

/** The symbol of a value at error correction level M or better. */
export function encodeQr(document: PreparedResources, value: string, blockId: string): Modules {
  let values = encoded.get(document);
  if (!values) {
    values = new Map();
    encoded.set(document, values);
  }
  let modules = values.get(value);
  if (!modules) {
    let symbol: Matrix | undefined;
    let full = false;
    try {
      [symbol] = bwip.raw({ bcid: 'qrcode', text: value, eclevel: 'M' });
    } catch (error) {
      // The library's own message may repeat the value, so only its kind is read.
      full = error instanceof Error && error.message.includes('qrcodeNoValidSymbol');
    }
    const { pixs, pixx, pixy } = symbol ?? {};
    if (!pixs || !pixx || !pixy) {
      const detail = full ? 'The value is too long for a QR code.' : 'It cannot be encoded.';
      throw renderError('render.symbol', blockId, detail);
    }
    modules = toModules(pixs, pixx, pixy);
    values.set(value, modules);
  }
  return modules;
}
