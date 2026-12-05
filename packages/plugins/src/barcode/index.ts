// A code of the kind its `symbology` names, drawn as vectors (adr/0045). The linear kinds are
// not built yet.
import type { BuiltInBlock } from '@pageloom/core';
import type { BlockPlugin } from '@pageloom/engine';
import { codeParts } from '../shared/code';
import type { Symbology } from '../shared/encode';
import { issue } from '../shared/issues';
import type { SymbolContent } from '../shared/symbol';
import { barcodeSchema } from './schema';

export type BarcodeBlock = Extract<BuiltInBlock, { t: 'qr' | 'barcode' }>;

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
]);

export const barcode: BlockPlugin<BarcodeBlock, SymbolContent> = {
  apiVersion: 1,
  type: 'barcode',
  version: 1,
  schema: barcodeSchema,
  defaults: { value: '', symbology: 'datamatrix' },
  ...codeParts<BarcodeBlock>(
    // Only blocks that name one of these get here.
    ({ symbology }) => SYMBOLOGIES.get(symbology as string) as Symbology,
    ({ symbology }, path) => {
      if (symbology !== undefined && SYMBOLOGIES.has(symbology)) return [];
      const detail = `A barcode names one of: ${[...SYMBOLOGIES.keys()].join(', ')}.`;
      return [issue('render.unsupported', `${path}.symbology`, detail)];
    },
  ),
};
