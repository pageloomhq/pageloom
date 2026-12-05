// A QR code of a text from the template or its data, drawn as vectors (adr/0045).
import type { BuiltInBlock } from '@pageloom/core';
import type { BlockPlugin, MeasureContext, ValueReader } from '@pageloom/engine';
import { issue, unsupported } from '../shared/issues';
import { drawSymbol, type SymbolContent, symbolBox, symbolSize } from '../shared/symbol';
import { encodeQr } from './encode';
import { qrSchema } from './schema';

export type QrBlock = Extract<BuiltInBlock, { t: 'qr' | 'barcode' }>;

// The empty modules a reader needs around a QR code.
const QUIET = 4;
// No QR code holds more characters than this, all digits; others hold fewer.
const MOST_CHARACTERS = 7089;

/** Whether half of a surrogate pair stands alone: such a pair is otherwise read as one. */
function halved(text: string): boolean {
  for (const character of text) {
    const code = character.codePointAt(0) as number;
    if (code >= 0xd800 && code <= 0xdfff) return true;
  }
  return false;
}

const textOf = ({ value }: QrBlock, values: ValueReader) =>
  typeof value === 'string' ? value : values.text(value.binding);

const modulesOf = (block: QrBlock, { values, resources }: MeasureContext) =>
  encodeQr(resources, textOf(block, values), block.id);

export const qr: BlockPlugin<QrBlock, SymbolContent> = {
  apiVersion: 1,
  type: 'qr',
  version: 1,
  schema: qrSchema,
  defaults: { value: '' },
  // Nothing is encoded here: the engine has yet to count what there is to encode.
  validate(block, { path, values }) {
    const issues = unsupported(block, ['symbology'], path);
    const text = textOf(block, values);
    const { length } = text;
    if (halved(text)) {
      // Such as half of an emoji, where something cut the text short.
      const detail = 'It holds half of a character.';
      issues.push(issue('render.symbol', `${path}.value`, detail));
    } else if (length === 0) {
      issues.push(issue('render.symbol', `${path}.value`, 'It is empty.'));
    } else if (length > MOST_CHARACTERS) {
      issues.push(issue('render.symbol', `${path}.value`, 'It is too long for a QR code.'));
    }
    return issues;
  },
  dataPaths: ({ value }) => (typeof value === 'string' ? [] : [value.binding]),
  resources: (block, _, values) => [{ kind: 'symbol', value: textOf(block, values) }],
  measure: (block, ctx) => symbolSize(modulesOf(block, ctx), QUIET),
  layout: (block, ctx, width) => symbolBox(block, ctx, width, modulesOf(block, ctx), QUIET),
  draw: drawSymbol,
  tags: () => 'Figure',
};
