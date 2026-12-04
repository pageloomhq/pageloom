// Turns `if`, `repeat` and `component` blocks into the blocks they show, before anything is
// measured (adr/0038).
// Plugins and the paginator see only ordinary blocks.
import { type Block, type BuiltInBlock, LIMITS } from '@pageloom/core';
import { renderError } from '../render/error';
import { blocksWithin } from './blocks';
import type { Values } from './values';

type IfBlock = Extract<BuiltInBlock, { t: 'if' }> & Block;
type RepeatBlock = Extract<BuiltInBlock, { t: 'repeat' }> & Block;
type ComponentBlock = Extract<BuiltInBlock, { t: 'component' }> & Block;

/** The blocks of each component, by name. */
export type Components = Readonly<Record<string, readonly Block[]>>;

// What a container may carry that changes nothing on the page. Anything else, such as a style or a
// page break, would be lost with the container.
const KEPT: Record<string, ReadonlySet<string>> = {
  if: new Set(['id', 't', 'name', 'meta', 'when', 'children', 'else']),
  repeat: new Set(['id', 't', 'name', 'meta', 'binding', 'where', 'sortBy', 'children']),
  component: new Set(['id', 't', 'name', 'meta', 'ref']),
};

// Looking at a container takes far more time than a step of an expression.
const CONTAINER_STEPS = 10;

const isIf = (block: Block): block is IfBlock => block.t === 'if';
const isRepeat = (block: Block): block is RepeatBlock => block.t === 'repeat';
const isComponent = (block: Block): block is ComponentBlock => block.t === 'component';
const isContainer = (block: Block) => isIf(block) || isRepeat(block) || isComponent(block);

function blocksOf(components: Components, { id, ref }: ComponentBlock): readonly Block[] {
  const found = Object.hasOwn(components, ref) ? components[ref] : undefined;
  if (!found) throw renderError('render.unsupported', `${id}.ref`, 'The component does not exist.');
  return found;
}

/** The copies made within one item of a repeat, by the ID the template gives each block. */
type Copies = Map<string, string>;

export interface Expansion {
  /** The ordinary blocks these show. */
  expand(blocks: readonly Block[]): Block[];
  /** What a block of the result reads: the document's values, or those of its item. */
  valuesOf(id: string): Values;
  /**
   * The block a link of block `from` to `target` leads to: the copy in the same item, if there is
   * one, otherwise the first. For a container such as a `repeat`, the first block it shows there.
   */
  linkTarget(from: string, target: string): string;
}

export function createExpansion(root: Values, components: Components = {}): Expansion {
  const values = new Map<string, Values>();
  const copiesOf = new Map<string, readonly Copies[]>();
  const first = new Map<string, string>();
  let made = 0;

  const refuseLost = (block: Block) => {
    const lost = Object.keys(block).find((key) => !KEPT[block.t]?.has(key));
    if (lost) throw renderError('render.unsupported', `${block.id}.${lost}`);
  };

  /** Notes what links to `written` lead to, within each item around it and in the document. */
  const note = (written: string, id: string, copies: readonly Copies[]) => {
    for (const around of copies) if (!around.has(written)) around.set(written, id);
    if (!first.has(written)) first.set(written, id);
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
      // Every block looked at is work, also one that shows nothing for these data.
      own.work(isContainer(block) ? CONTAINER_STEPS : 1, block.id);
      const from = into.length;
      if (isIf(block)) {
        refuseLost(block);
        const holds = own.condition(block.when, `${block.id}.when`);
        walk(holds ? block.children : (block.else ?? []), own, suffix, copies, into);
      } else if (isComponent(block)) {
        refuseLost(block);
        // `@` is in no ID of a template, and keeps these copies apart from those of a repeat.
        const used = `${suffix}@${block.id}`;
        walk(blocksOf(components, block), own, used, [new Map(), ...copies], into);
      } else if (isRepeat(block)) {
        refuseLost(block);
        const { binding, where, sortBy, children } = block;
        const rules = { ...(where && { where }), ...(sortBy && { sortBy }) };
        const items = own.items(binding, rules, block.id);
        if (children.length > 0) {
          for (const [i, item] of items.entries()) {
            // `~` is in no ID of a template, so a copy takes no other block's.
            walk(children, item(), `${suffix}~${i}`, [new Map(), ...copies], into);
          }
        }
      } else {
        // Only the block itself gets an ID of its own, so one holding others cannot be copied yet.
        if (suffix && blocksWithin(block).length > 0) {
          throw renderError('render.unsupported', block.id, 'Blocks within a repeated block.');
        }
        if (++made > LIMITS.blocks) throw renderError('render.block_limit', block.id);
        const id = `${block.id}${suffix}`;
        values.set(id, own);
        copiesOf.set(id, copies);
        note(block.id, id, copies);
        into.push(suffix ? { ...block, id } : block);
        continue;
      }
      const shown = into[from];
      if (shown) note(block.id, shown.id, copies);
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

/**
 * Every ordinary block these may show, whatever the data: both branches of every `if`, what a
 * `repeat` holds, and each component used, once. So no hidden block is of a type unknown.
 */
export function branches(blocks: readonly Block[], components: Components = {}): Block[] {
  const seen = new Set<string>();
  const within = (list: readonly Block[]): Block[] =>
    list.flatMap((block) => {
      if (isIf(block)) return within([...block.children, ...(block.else ?? [])]);
      if (isRepeat(block)) return within(block.children);
      if (!isComponent(block)) return [block];
      if (seen.has(block.ref)) return [];
      seen.add(block.ref);
      return within(blocksOf(components, block));
    });
  return within(blocks);
}
