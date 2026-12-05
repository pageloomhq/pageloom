// A code of the kind its `symbology` names, drawn as vectors (adr/0045).
import type { BuiltInBlock } from '@pageloom/core';
import type { BlockPlugin } from '@pageloom/engine';
import { codeParts, textOf } from '../shared/code';
import { encodeBars, type Symbology } from '../shared/encode';
import { issue } from '../shared/issues';
import { type SymbolContent, symbolBox, symbolSize } from '../shared/symbol';
import { layoutBars, readableRequests } from './linear';
import { barcodeSchema } from './schema';

export type BarcodeBlock = Extract<BuiltInBlock, { t: 'qr' | 'barcode' }>;

function ascii(text: string): boolean {
  for (let i = 0; i < text.length; i++) if (text.charCodeAt(i) > 127) return false;
  return true;
}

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
  ['ean13', { bcid: 'ean13', name: 'EAN-13', quiet: 11, linear: { text: 'digits' } }],
  ['ean8', { bcid: 'ean8', name: 'EAN-8', quiet: 7, linear: { text: 'digits' } }],
  ['upca', { bcid: 'upca', name: 'UPC-A', quiet: 9, linear: { text: 'digits' } }],
  ['upce', { bcid: 'upce', name: 'UPC-E', quiet: 9, linear: { text: 'digits' } }],
  ['itf14', { bcid: 'itf14', name: 'ITF-14', quiet: 10, linear: { text: 'digits' } }],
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
  // About 2 mm of quiet zone, in the points its bars come in.
  ['japanpost', { bcid: 'japanpost', name: 'Japan Post', quiet: 6, linear: 'heights' }],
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
    return symbolBox(block, ctx, width, modules, quiet, 1);
  },
};
