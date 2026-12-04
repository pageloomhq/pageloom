// Turns `if` blocks into the blocks they show, before anything is measured (adr/0038). Plugins and
// the paginator see only ordinary blocks.
import type { Block, BuiltInBlock } from '@pageloom/core';
import { renderError } from '../render/error';
import type { Values } from './values';

type IfBlock = Extract<BuiltInBlock, { t: 'if' }> & Block;

// What a container may carry that changes nothing on the page. Anything else, such as a style or a
// page break, would be lost with the container.
const KEPT = new Set(['id', 't', 'name', 'meta', 'when', 'children', 'else']);

const isIf = (block: Block): block is IfBlock => block.t === 'if';

export function expand(blocks: readonly Block[], values: Values): Block[] {
  return blocks.flatMap((block) => {
    if (!isIf(block)) return [block];
    const lost = Object.keys(block).find((key) => !KEPT.has(key));
    if (lost) throw renderError('render.unsupported', `${block.id}.${lost}`);
    const shown = values.condition(block.when, `${block.id}.when`)
      ? block.children
      : (block.else ?? []);
    return expand(shown, values);
  });
}

/** Every block of both branches of every `if`, so that no hidden one is of a type unknown. */
export function branches(blocks: readonly Block[]): Block[] {
  return blocks.flatMap((block) =>
    isIf(block) ? branches([...block.children, ...(block.else ?? [])]) : [block],
  );
}
