// A code of the kind its `symbology` names, drawn as vectors (adr/0045).
import type { BuiltInBlock } from '@pageloom/core';
import type { BlockPlugin } from '@pageloom/engine';
import { codeParts, textOf } from '../shared/code';
import { encodeBars, type Symbology } from '../shared/encode';
import { issue } from '../shared/issues';
import { type Scale, type SymbolContent, symbolBox, symbolSize } from '../shared/symbol';
import { layoutBars, readableRequests } from './linear';
import { barcodeSchema } from './schema';

export type BarcodeBlock = Extract<BuiltInBlock, { t: 'qr' | 'barcode' }>;

function ascii(text: string): boolean {
  for (let i = 0; i < text.length; i++) if (text.charCodeAt(i) > 127) return false;
  return true;
}

function digitsOnly(text: string): boolean {
  for (const character of text) if (character < '0' || character > '9') return false;
  return true;
}

/** A kind that holds digits and prints them all. */
function digitKind(bcid: string, name: string, quiet: number): Symbology {
  return {
    bcid,
    name,
    quiet,
    linear: { text: 'digits' },
    // The encoder takes a space and what follows for something else, or leaves spaces out.
    refuses: (value) => (digitsOnly(value) ? undefined : `This code takes digits only (${name}).`),
  };
}

/**
 * A postal code and address number as the code holds them, or nothing if the value is not such.
 * Japan Post's manual leaves out the hyphen within the postal code and the one that joins it to
 * the address number; those within the address number stay.
 */
function japanPost(value: string): string | undefined {
  let at = 0;
  let code = '';
  for (const length of [3, 4]) {
    const part = value.slice(at, at + length);
    if (part.length !== length || !digitsOnly(part)) return undefined;
    code += part;
    at += length;
    if (value[at] === '-') at++;
  }
  const address = value.slice(at);
  for (const character of address) {
    const letter = character >= 'A' && character <= 'Z';
    if (!letter && !digitsOnly(character) && character !== '-') return undefined;
  }
  return code + address;
}

// The sizes Japan Post allows, 8 to 11.5 point, as shares of the usual 10.
const JAPAN_POST: Scale = { usual: 1, least: 0.8, most: 1.15 };

// A map, so that no name a template gives can find what every object has.
export const SYMBOLOGIES: ReadonlyMap<string, Symbology> = new Map<string, Symbology>([
  ['datamatrix', { bcid: 'datamatrix', name: 'Data Matrix', quiet: 1 }],
  [
    'gs1datamatrix',
    {
      bcid: 'gs1datamatrix',
      name: 'GS1 Data Matrix',
      quiet: 1,
      // The encoder drops it, and so would print another value than the one given.
      refuses: (value) => (value.endsWith('(') ? 'It ends in the middle of a field.' : undefined),
    },
  ],
  ['pdf417', { bcid: 'pdf417', name: 'PDF417', quiet: 2 }],
  // Its finder is in the middle, so it needs no empty modules around it.
  // Aztec takes several times as long as the others to encode a long value.
  ['aztec', { bcid: 'azteccode', name: 'Aztec', quiet: 0, mostBytes: 1000 }],
  ['ean13', digitKind('ean13', 'EAN-13', 11)],
  ['ean8', digitKind('ean8', 'EAN-8', 7)],
  ['upca', digitKind('upca', 'UPC-A', 9)],
  ['upce', digitKind('upce', 'UPC-E', 9)],
  ['itf14', digitKind('itf14', 'ITF-14', 10)],
  ['code39', { bcid: 'code39', name: 'Code 39', quiet: 10, linear: { text: 'value' } }],
  [
    'code128',
    {
      bcid: 'code128',
      name: 'Code 128',
      quiet: 10,
      linear: { text: 'value' },
      // A reader takes its bytes for Latin-1, and so would read another text than the one given.
      refuses: (value) => (ascii(value) ? undefined : 'A Code 128 code holds ASCII only.'),
    },
  ],
  ['nw7', { bcid: 'rationalizedCodabar', name: 'Codabar', quiet: 10, linear: { text: 'value' } }],
  [
    'japanpost',
    {
      bcid: 'japanpost',
      name: 'Japan Post',
      // 2.5 mm in points at the usual size, so that 2 mm are left at the smallest.
      quiet: (2.5 / 25.4) * 72,
      linear: 'heights',
      refuses: (value) =>
        japanPost(value) === undefined
          ? 'It starts with a postal code of 7 digits, such as 100-0013, then capitals, digits and -.'
          : undefined,
      encodes: (value) => japanPost(value) as string,
    },
  ],
]);

const parts = codeParts<BarcodeBlock>(
  // Only blocks that name one of these get here.
  ({ symbology }) => SYMBOLOGIES.get(symbology as string) as Symbology,
  ({ symbology }, path) => {
    if (symbology !== undefined && SYMBOLOGIES.has(symbology)) return [];
    const detail = `A barcode names one of: ${[...SYMBOLOGIES.keys()].join(', ')}.`;
    return [issue('render.unsupported', `${path}.symbology`, detail)];
  },
);

const kindOf = ({ symbology }: BarcodeBlock) => SYMBOLOGIES.get(symbology as string) as Symbology;

export const barcode: BlockPlugin<BarcodeBlock, SymbolContent> = {
  apiVersion: 1,
  type: 'barcode',
  version: 1,
  schema: barcodeSchema,
  defaults: { value: '', symbology: 'datamatrix' },
  ...parts,
  resources(block, _, values) {
    const value = textOf(block, values);
    return [{ kind: 'symbol', value }, ...readableRequests(value, kindOf(block), block.id)];
  },
  measure(block, ctx) {
    const symbology = kindOf(block);
    const { linear, quiet } = symbology;
    if (!linear) return parts.measure(block, ctx);
    const value = textOf(block, ctx.values);
    const { modules } = encodeBars(ctx.resources, symbology, value, block.id);
    // Bars that differ in height have their own size, in points.
    return symbolSize(modules, quiet, linear === 'heights' ? 1 : undefined);
  },
  layout(block, ctx, width) {
    const symbology = kindOf(block);
    const { linear, quiet } = symbology;
    if (!linear) return parts.layout(block, ctx, width);
    if (linear !== 'heights') return layoutBars(block, symbology, ctx, width);
    const value = textOf(block, ctx.values);
    const { modules } = encodeBars(ctx.resources, symbology, value, block.id);
    return symbolBox(block, ctx, width, modules, quiet, JAPAN_POST);
  },
};
