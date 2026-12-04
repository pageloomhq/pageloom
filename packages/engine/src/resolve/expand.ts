// Turns `if` and `repeat` blocks into the blocks they show, before anything is measured (adr/0038).
// Plugins and the paginator see only ordinary blocks.
import { type Block, type BuiltInBlock, LIMITS } from '@pageloom/core';
import { renderError } from '../render/error';
import type { Values } from './values';

type IfBlock = Extract<BuiltInBlock, { t: 'if' }> & Block;
type RepeatBlock = Extract<BuiltInBlock, { t: 'repeat' }> & Block;

// What a container may carry that changes nothing on the page. Anything else, such as a style or a
// page break, would be lost with the container.
const KEPT: Record<string, ReadonlySet<string>> = {
  if: new Set(['id', 't', 'name', 'meta', 'when', 'children', 'else']),
  repeat: new Set(['id', 't', 'name', 'meta', 'binding', 'where', 'sortBy', 'children']),
};

const isIf = (block: Block): block is IfBlock => block.t === 'if';
const isRepeat = (block: Block): block is RepeatBlock => block.t === 'repeat';

/** The copies made within one item of a repeat, by the ID the template gives each block. */
type Copies = Map<string, string>;

export interface Expansion {
  /** The ordinary blocks these show. */
  expand(blocks: readonly Block[]): Block[];
  /** What a block of the result reads: the document's values, or those of its item. */
  valuesOf(id: string): Values;
  /**
   * The block a link of block `from` to `target` leads to: the copy in the same item, if there is
   * one, otherwise the first.
   */
  linkTarget(from: string, target: string): string;
}

export function createExpansion(root: Values): Expansion {
  const values = new Map<string, Values>();
  const copiesOf = new Map<string, readonly Copies[]>();
  const first = new Map<string, string>();
  let made = 0;

  const refuseLost = (block: Block) => {
    const lost = Object.keys(block).find((key) => !KEPT[block.t]?.has(key));
    if (lost) throw renderError('render.unsupported', `${block.id}.${lost}`);
  };

  // `copies` are those of the items around the blocks, the innermost first.
  const walk = (
    blocks: readonly Block[],
    own: Values,
    suffix: string,
    copies: readonly Copies[],
    into: Block[],
  ): Block[] => {
    for (const block of blocks) {
      if (isIf(block)) {
        refuseLost(block);
        const holds = own.condition(block.when, `${block.id}.when`);
        walk(holds ? block.children : (block.else ?? []), own, suffix, copies, into);
      } else if (isRepeat(block)) {
        refuseLost(block);
        const { binding, where, sortBy, children } = block;
        const rules = { ...(where && { where }), ...(sortBy && { sortBy }) };
        const items = own.items(binding, rules, block.id);
        for (const [i, item] of items.entries()) {
          // `~` is in no ID of a template, so a copy takes no other block's.
          walk(children, item, `${suffix}~${i}`, [new Map(), ...copies], into);
        }
      } else {
        if (++made > LIMITS.blocks) throw renderError('render.block_limit', block.id);
        const id = `${block.id}${suffix}`;
        values.set(id, own);
        copiesOf.set(id, copies);
        for (const around of copies) if (!around.has(block.id)) around.set(block.id, id);
        if (!first.has(block.id)) first.set(block.id, id);
        into.push(suffix ? { ...block, id } : block);
      }
    }
    return into;
  };

  return {
    expand: (blocks) => walk(blocks, root, '', [], []),
    valuesOf: (id) => values.get(id) ?? root,
    linkTarget(from, target) {
      const near = copiesOf.get(from)?.find((copies) => copies.has(target));
      return near?.get(target) ?? first.get(target) ?? target;
    },
  };
}

/** Every block inside every `if` and `repeat`, so that no hidden one is of a type unknown. */
export function branches(blocks: readonly Block[]): Block[] {
  return blocks.flatMap((block) => {
    if (isIf(block)) return branches([...block.children, ...(block.else ?? [])]);
    return isRepeat(block) ? branches(block.children) : [block];
  });
}
