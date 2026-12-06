// What the `qr` and `barcode` plugins do alike: read their value, and set it as modules.
import type { BuiltInBlock } from '@pageloom/core';
import type { BlockPlugin, MeasureContext, ValidationIssue, ValueReader } from '@pageloom/engine';
import { altIssues } from './alt';
import { encodeModules, type Symbology } from './encode';
import { issue } from './issues';
import { drawSymbol, type SymbolContent, symbolBox, symbolSize } from './symbol';

type Coded = Extract<BuiltInBlock, { t: 'qr' | 'barcode' }>;

// No symbol of these kinds holds more characters than this, all digits; most hold far fewer.
const MOST_CHARACTERS = 7089;

export const textOf = ({ value }: Coded, values: ValueReader) =>
  typeof value === 'string' ? value : values.text(value.binding);

/** Whether half of a surrogate pair stands alone: such a pair is otherwise read as one. */
function halved(text: string): boolean {
  for (const character of text) {
    const code = character.codePointAt(0) as number;
    if (code >= 0xd800 && code <= 0xdfff) return true;
  }
  return false;
}

/** Issues with the value as the data gives it, found without encoding it. */
function valueIssues(text: string, path: string, symbology?: Symbology): ValidationIssue[] {
  const at = `${path}.value`;
  // Half of an emoji, say, where something cut the text short.
  if (halved(text)) return [issue('render.symbol', at, 'It holds half of a character.')];
  if (text.length === 0) return [issue('render.symbol', at, 'It is empty.')];
  if (text.length > MOST_CHARACTERS) {
    return [issue('render.symbol', at, 'It is too long for a code.')];
  }
  const { mostBytes, name = '', refuses } = symbology ?? {};
  if (mostBytes !== undefined && new TextEncoder().encode(text).length > mostBytes) {
    const detail = `The value is too long for a ${name} code: at most ${mostBytes} bytes of UTF-8.`;
    return [issue('render.symbol', at, detail)];
  }
  const refused = refuses?.(text);
  return refused ? [issue('render.symbol', at, refused)] : [];
}

/**
 * The parts of a plugin that draws a value as modules. `symbologyOf` is only asked of blocks that
 * `issues` found nothing wrong with.
 */
export function codeParts<B extends Coded>(
  symbologyOf: (block: B) => Symbology,
  issues: (block: B, path: string) => ValidationIssue[],
) {
  const modulesOf = (block: B, { values, resources }: MeasureContext) =>
    encodeModules(resources, symbologyOf(block), textOf(block, values), block.id);

  return {
    // Nothing is encoded here: the engine has yet to count what there is to encode.
    validate: (block, { path, values }) => {
      const found = issues(block, path);
      // Only a block with nothing else wrong names a symbology.
      const symbology = found.length === 0 ? symbologyOf(block) : undefined;
      return [
        ...found,
        ...altIssues(block.alt, path),
        ...valueIssues(textOf(block, values), path, symbology),
      ];
    },
    dataPaths: ({ value }) => (typeof value === 'string' ? [] : [value.binding]),
    resources: (block, _, values) => [{ kind: 'symbol', value: textOf(block, values) }],
    measure: (block, ctx) => symbolSize(modulesOf(block, ctx), symbologyOf(block).quiet),
    layout: (block, ctx, width) =>
      symbolBox(block, ctx, width, modulesOf(block, ctx), symbologyOf(block).quiet),
    draw: drawSymbol,
    tags: () => 'Figure',
    // A code reads as what it is, and never as its value, which may be private.
    alt: ({ alt, t }) => alt?.trim() || (t === 'qr' ? 'QR code' : 'Barcode'),
  } satisfies Partial<BlockPlugin<B, SymbolContent>>;
}
