// Bars with their value under them in readable text (adr/0045).
import type { BuiltInBlock } from '@pageloom/core';
import {
  GROUP_BOX_TYPE,
  type LayoutBox,
  type LayoutContext,
  type ResourceRequest,
  renderError,
} from '@pageloom/engine';
import { textOf } from '../shared/code';
import { encodeBars, type Symbology } from '../shared/encode';
import { textContent, textRequests } from '../shared/runs';
import { MODULE, SMALLEST, type SymbolContent } from '../shared/symbol';

type Block = Extract<BuiltInBlock, { t: 'qr' | 'barcode' }>;

// The height of bars in points where nothing sets one, and the least that still scans.
const BARS = 36;
const SHORTEST = 8;
// The smallest the text under the bars is made to fit them, in points.
const LEAST_TEXT = 5;

/**
 * The value as it is printed. A control character, which a code may hold, shows as a space, and
 * every space is one that is kept and never broken at, as the bars hold them all.
 */
function printable(value: string): string {
  let shown = '';
  for (let i = 0; i < value.length; i++) {
    const code = value.charCodeAt(i);
    shown += code <= 32 || code === 127 ? '\u00a0' : value[i];
  }
  return shown;
}

const runsOf = (text: string) => [{ r: 'text' as const, text }];

/** What the text under the bars may be set from, asked before anything is encoded. */
export function readableRequests(
  value: string,
  { linear }: Symbology,
  path: string,
): ResourceRequest[] {
  if (typeof linear !== 'object') return [];
  // A check digit may be added, which is not known yet.
  const text = linear.text === 'digits' ? `${value}0123456789` : printable(value);
  return textRequests(runsOf(text), path);
}

export function layoutBars(
  block: Block,
  symbology: Symbology,
  ctx: LayoutContext,
  width: number,
): LayoutBox<SymbolContent> {
  const { style, frameHeight, resources, values, text } = ctx;
  const { color, spaceBefore = 0, spaceAfter = 0 } = style;
  if (color.kind !== 'solid') {
    throw renderError('render.unsupported', block.id, 'Only solid colours.');
  }
  const value = textOf(block, values);
  const { modules, digits } = encodeBars(resources, symbology, value, block.id);
  const { linear, quiet } = symbology;
  const across = modules.across + 2 * quiet;
  const framed = frameHeight !== undefined;
  // In a frame the bars fill it; elsewhere they are only made smaller, to fit the width.
  const module = framed ? width / across : Math.min(MODULE, width / across);
  const tooSmall = () => {
    const detail = 'It would be too small to scan: give it more room, or less to hold.';
    return renderError('render.symbol', block.id, detail);
  };
  if (!(module >= SMALLEST)) throw tooSmall();
  const shown = typeof linear === 'object' && linear.text === 'digits' ? digits : printable(value);
  // Left to right whatever the style says, as bidi order would move its punctuation.
  const centred = { ...style, align: 'center' as const, direction: 'ltr' as const };
  const set = (size: number) => textContent(runsOf(shown), { ...centred, size }, ctx, block.id);
  const room = across * module;
  const wanted = text.measure(set(style.size)).max;
  // Made smaller to stand on one line; a hair under, as widths do not scale exactly.
  const size = wanted > room ? style.size * (room / wanted) * 0.999 : style.size;
  if (size < Math.min(style.size, LEAST_TEXT)) {
    const detail =
      'The text under the bars would be too small: give it more room, or less to hold.';
    throw renderError('render.symbol', block.id, detail);
  }
  const line = text.layout(set(size), room);
  const height = framed ? frameHeight - line.height : BARS;
  if (!(height >= SHORTEST)) throw tooSmall();
  const top = framed ? 0 : spaceBefore;
  // Every bar is as high as every other, which in modules is this.
  const tall = height / module;
  const bars = {
    across: modules.across,
    down: tall,
    runs: modules.runs.map((part, i) => (i % 4 === 3 ? tall : part)),
  };
  const whole = {
    kind: 'atomic' as const,
    children: [],
    breaks: [],
    keep: {},
    source: { blockId: block.id, path: block.id },
  };
  const readable: LayoutBox = {
    ...whole,
    id: `${block.id}.text`,
    type: GROUP_BOX_TYPE,
    x: 0,
    y: top + height,
    width: room,
    height: line.height,
    lines: line.lines,
  };
  return {
    ...whole,
    id: block.id,
    type: block.t,
    x: 0,
    y: 0,
    width,
    height: framed ? frameHeight : spaceBefore + height + line.height + spaceAfter,
    content: { color, left: quiet * module, top, module, modules: bars },
    children: [readable],
    keep: { allowSplit: false },
  };
}
