// A QR code of a text from the template or its data, drawn as vectors (adr/0045).
import type { BuiltInBlock } from '@pageloom/core';
import type { BlockPlugin } from '@pageloom/engine';
import { codeParts } from '../shared/code';
import type { Symbology } from '../shared/encode';
import { unsupported } from '../shared/issues';
import type { SymbolContent } from '../shared/symbol';
import { qrSchema } from './schema';

export type QrBlock = Extract<BuiltInBlock, { t: 'qr' | 'barcode' }>;

// Error correction level M, or better where it costs no size.
const QR: Symbology = { bcid: 'qrcode', name: 'QR', quiet: 4, options: { eclevel: 'M' } };

export const qr: BlockPlugin<QrBlock, SymbolContent> = {
  apiVersion: 1,
  type: 'qr',
  version: 1,
  schema: qrSchema,
  defaults: { value: '' },
  ...codeParts<QrBlock>(
    () => QR,
    (block, path) => unsupported(block, ['symbology'], path),
  ),
};
