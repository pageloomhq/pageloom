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
type ListBlock = Extract<BuiltInBlock, { t: 'list' }> & Block;

/** The blocks a container holds, and how to put back what each of them shows. */
export interface Held {
  blocks: readonly Block[];
  /** The container with what each of `blocks` shows in its place. */
  with(shown: readonly (readonly Block[])[]): Block;
}

/** What a container holds, if the block is one: its plugin says so. */
export type HeldBy = (block: Block) => Held | undefined;

/** The blocks of each component, by name. */
export type Components = Readonly<Record<string, readonly Block[]>>;

// What a container may carry that changes nothing on the page. Anything else, such as a style or a
// page break, would be lost with the container.
const KEPT: Record<string, ReadonlySet<string>> = {
  if: new Set(['id', 't', 'name', 'meta', 'when', 'children', 'else']),
  repeat: new Set(['id', 't', 'name', 'meta', 'binding', 'where', 'sortBy', 'children']),
  component: new Set(['id', 't', 'name', 'meta', 'ref']),
  list: new Set(['id', 't', 'name', 'meta', 'ordered', 'items', 'binding']),
};

// Looking at a container takes far more time than a step of an expression.
const CONTAINER_STEPS = 10;

/** The deepest level of a list: six levels, counted from 0. */
const MOST_LEVEL = 5;

const isIf = (block: Block): block is IfBlock => block.t === 'if';
const isRepeat = (block: Block): block is RepeatBlock => block.t === 'repeat';
const isComponent = (block: Block): block is ComponentBlock => block.t === 'component';
const isList = (block: Block): block is ListBlock => block.t === 'list';
const isContainer = (block: Block) =>
  isIf(block) || isRepeat(block) || isComponent(block) || isList(block);

function blocksOf(components: Components, { id, ref }: ComponentBlock): readonly Block[] {
  const found = Object.hasOwn(components, ref) ? components[ref] : undefined;
  if (!found) throw renderError('render.unsupported', `${id}.ref`, 'The component does not exist.');
  return found;
}

/**
 * What one item of a repeat, or one use of a component, made: the blocks numbered from `from` up to
 * `to`, in the order they were made.
 */
interface Span {
  from: number;
  to: number;
  around: Span | undefined;
}

/** A block that links can lead to, and its number. */
interface Place {
  at: number;
  id: string;
}

/** The first of the places, which are in order, at or after a number. */
function firstFrom(places: readonly Place[], from: number): Place | undefined {
  let low = 0;
  let high = places.length;
  while (low < high) {
    const middle = (low + high) >> 1;
    if ((places[middle] as Place).at < from) low = middle + 1;
    else high = middle;
  }
  return places[low];
}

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

export function createExpansion(root: Values, components: Components, heldBy: HeldBy): Expansion {
  const values = new Map<string, Values>();
  // The innermost item or use around each block, and where each ID of the template was copied to.
  const spanOf = new Map<string, Span>();
  const places = new Map<string, Place[]>();
  let made = 0;

  const refuseLost = (block: Block) => {
    const lost = Object.keys(block).find((key) => !KEPT[block.t]?.has(key));
    if (lost) throw renderError('render.unsupported', `${block.id}.${lost}`);
  };

  /** Notes that links to `written` may lead to the block numbered `at`. */
  const note = (written: string, at: number, id: string) => {
    const found = places.get(written);
    if (found) found.push({ at, id });
    else places.set(written, [{ at, id }]);
  };

  // `span` is that of the innermost item or use around the blocks.
  const walk = (
    blocks: readonly Block[],
    own: Values,
    suffix: string,
    span: Span | undefined,
    into: Block[],
    // The level of the list the blocks are items of, or -1 if they are in none.
    level = -1,
  ): Block[] => {
    /** Walks what one item or use holds. */
    const within = (held: readonly Block[], values: Values, ending: string, deeper = level) => {
      const inner: Span = { from: made, to: Number.POSITIVE_INFINITY, around: span };
      walk(held, values, ending, inner, into, deeper);
      inner.to = made;
    };
    for (const block of blocks) {
      // Every block looked at is work, also one that shows nothing for these data.
      own.work(isContainer(block) ? CONTAINER_STEPS : 1, block.id);
      const from = into.length;
      const at = made;
      if (isIf(block)) {
        refuseLost(block);
        const holds = own.condition(block.when, `${block.id}.when`);
        walk(holds ? block.children : (block.else ?? []), own, suffix, span, into, level);
      } else if (isComponent(block)) {
        refuseLost(block);
        // `@` is in no ID of a template, and keeps these copies apart from those of a repeat.
        within(blocksOf(components, block), own, `${suffix}@${block.id}`);
      } else if (isList(block)) {
        refuseLost(block);
        const next = level + 1;
        if (next > MOST_LEVEL)
          throw renderError('render.unsupported', block.id, 'Lists nest six levels.');
        const kind = block.ordered ? 'number' : 'bullet';
        // What one item shows: its first block, a paragraph, carries the marker (adr/0077).
        const item = (held: readonly Block[], values: Values, ending: string) => {
          const first = into.length;
          within(held, values, ending, next);
          const shown = into[first];
          if (!shown || (shown.t === 'paragraph' && shown.paragraph?.list)) return;
          if (shown.t !== 'paragraph') {
            throw renderError(
              'render.unsupported',
              shown.id,
              'An item of a list starts with a paragraph.',
            );
          }
          into[first] = {
            ...shown,
            paragraph: { ...shown.paragraph, list: { kind, level: next } },
          };
        };
        if (block.binding !== undefined) {
          const items = own.items(block.binding, {}, block.id);
          for (const [i, make] of items.entries())
            item(block.items[0] ?? [], make(), `${suffix}~${i}`);
        } else {
          for (const held of block.items) item(held, own, suffix);
        }
      } else if (isRepeat(block)) {
        refuseLost(block);
        const { binding, where, sortBy, children } = block;
        const rules = { ...(where && { where }), ...(sortBy && { sortBy }) };
        const items = own.items(binding, rules, block.id);
        if (children.length > 0) {
          for (const [i, item] of items.entries()) {
            // `~` is in no ID of a template, so a copy takes no other block's.
            within(children, item(), `${suffix}~${i}`);
          }
        }
      } else {
        const held = heldBy(block);
        // Other blocks that hold blocks have no way to give those IDs of their own yet.
        if (suffix && !held && blocksWithin(block).length > 0) {
          throw renderError('render.unsupported', block.id, 'Blocks within a repeated block.');
        }
        if (++made > LIMITS.blocks) throw renderError('render.block_limit', block.id);
        const id = `${block.id}${suffix}`;
        values.set(id, own);
        if (span) spanOf.set(id, span);
        // Before what it holds, so that the places of each ID stay in order.
        note(block.id, at, id);
        if (held) {
          const shown = held.blocks.map((child) => walk([child], own, suffix, span, []));
          into.push({ ...held.with(shown), id });
        } else {
          into.push(suffix ? { ...block, id } : block);
        }
        continue;
      }
      const shown = into[from];
      if (shown) note(block.id, at, shown.id);
    }
    return into;
  };

  return {
    expand: (blocks) => walk(blocks, root, '', undefined, []),
    valuesOf: (id) => values.get(id) ?? root,
    linkTarget(from, target) {
      const found = places.get(target);
      if (!found) return target;
      // The nearest item or use that made a copy of it.
      for (let span = spanOf.get(from); span; span = span.around) {
        const near = firstFrom(found, span.from);
        if (near && near.at < span.to) return near.id;
      }
      return (found[0] as Place).id;
    },
  };
}

/**
 * Every ordinary block these may show, whatever the data: both branches of every `if`, what a
 * `repeat` holds, and each component used, once. So no hidden block is of a type unknown.
 */
export function branches(
  blocks: readonly Block[],
  components: Components,
  heldBy: HeldBy,
): Block[] {
  const seen = new Set<string>();
  const within = (list: readonly Block[]): Block[] =>
    list.flatMap((block) => {
      if (isIf(block)) return within([...block.children, ...(block.else ?? [])]);
      if (isRepeat(block)) return within(block.children);
      if (isList(block)) return within(block.items.flat());
      if (!isComponent(block)) {
        const held = heldBy(block);
        return held ? [block, ...within(held.blocks)] : [block];
      }
      if (seen.has(block.ref)) return [];
      seen.add(block.ref);
      return within(blocksOf(components, block));
    });
  return within(blocks);
}
