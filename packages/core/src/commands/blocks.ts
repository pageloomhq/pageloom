// Block commands. Each is pure: it returns a new template and leaves its input as it was. New IDs
// come from the caller.
import type { Block, ContainerProps, TemplateDocument } from '../model/types';
import { validateTemplate } from '../model/validate';
import { checkValue } from './check';
import { CommandError } from './error';
import { checkPlacement, findBlock, getAt, subtree, survey, updateAt } from './locate';
import {
  entryFor,
  insertAt,
  type Placement,
  type Position,
  resolvePosition,
  slotOf,
} from './position';

export type InsertBlockArgs = { block: Block; at: Position } & Placement;

export function insertBlock(template: TemplateDocument, args: InsertBlockArgs): TemplateDocument {
  checkValue('Block', args.block);
  const found = survey(template);
  const target = resolvePosition(template, found, args.at);
  checkPlacement(found, args.block, target.depth);
  return insertAt(template, target, entryFor(target, args.block, args));
}

export type UpdateBlockArgs = {
  id: string;
  /** Properties to replace. */
  set?: Readonly<Record<string, unknown>>;
  /** Properties to remove, so that their defaults apply. */
  unset?: readonly string[];
};

const FIXED = ['id', 't'];

export function updateBlock(template: TemplateDocument, args: UpdateBlockArgs): TemplateDocument {
  const { id, set = {}, unset = [] } = args;
  const fixed = FIXED.find((key) => Object.hasOwn(set, key) || unset.includes(key));
  if (fixed) throw new CommandError('command.invalid_value', { property: fixed });

  const found = survey(template);
  const { trail, depth } = findBlock(found, id);
  const old = getAt(template, trail) as Block;
  const merged = Object.fromEntries(
    Object.entries({ ...old, ...set }).filter(([key]) => !unset.includes(key)),
  ) as unknown as Block;
  checkValue('Block', merged);
  checkPlacement(found, merged, depth, subtree(old).ids);
  return updateAt(template, trail, () => merged);
}

export type MoveBlockArgs = { id: string; to: Position } & Placement;

/**
 * Moves a block with everything in it. Between canvases the block keeps its frame unless a new one
 * is given; leaving a canvas drops it.
 */
export function moveBlock(template: TemplateDocument, args: MoveBlockArgs): TemplateDocument {
  const found = survey(template);
  const { trail } = findBlock(found, args.id);
  const block = getAt(template, trail) as Block;
  const inside = new Set(subtree(block).ids);
  const anchor =
    'before' in args.to
      ? args.to.before
      : 'after' in args.to
        ? args.to.after
        : 'block' in args.to.parent
          ? args.to.parent.block
          : undefined;
  if (anchor !== undefined && inside.has(anchor)) {
    throw new CommandError('command.invalid_position', { id: args.id, into: anchor });
  }

  const source = slotOf(trail);
  const old = getAt(template, [...source.list, source.index]);
  const without = updateAt(template, source.list, (list) =>
    (list as unknown[]).filter((_, i) => i !== source.index),
  );
  // Resolved without the block, so indexes mean positions in the list it joins.
  const rest = survey(without);
  const target = resolvePosition(without, rest, args.to);
  checkPlacement(rest, block, target.depth);

  const kept = source.canvas && target.canvas ? (old as Placement) : {};
  const frame = args.frame ?? kept.frame;
  const pushDown = args.pushDown ?? kept.pushDown;
  const locked = args.locked ?? kept.locked;
  const placement: Placement = {
    ...(frame !== undefined && { frame }),
    ...(pushDown !== undefined && { pushDown }),
    ...(locked !== undefined && { locked }),
  };
  return insertAt(without, target, entryFor(target, block, placement));
}

export type WrapInStackArgs = {
  /** Neighbouring blocks of one list, in any order. On a canvas, one block. */
  ids: readonly string[];
  stackId: string;
  props?: Omit<ContainerProps, 'children' | 'columns' | 'widths'>;
};

export function wrapInStack(template: TemplateDocument, args: WrapInStackArgs): TemplateDocument {
  const { ids, stackId, props } = args;
  const found = survey(template);
  const locations = ids.map((id) => findBlock(found, id));
  const slots = locations.map(({ trail }) => slotOf(trail)).sort((a, b) => a.index - b.index);
  const [first] = slots;
  const together =
    first !== undefined &&
    slots.every(
      (slot, i) =>
        slot.index === first.index + i &&
        slot.list.length === first.list.length &&
        slot.list.every((key, k) => key === first.list[k]),
    ) &&
    (!first.canvas || slots.length === 1);
  if (!together) throw new CommandError('command.invalid_position', { ids });

  const empty: Block = { ...props, id: stackId, t: 'stack', children: [] };
  checkValue('Block', empty);
  const list = getAt(template, first.list) as unknown[];
  const entries = list.slice(first.index, first.index + slots.length);
  const children = first.canvas ? [(entries[0] as { block: Block }).block] : (entries as Block[]);
  const stack: Block = { ...empty, children };
  const depth = (locations[0] as { depth: number }).depth;
  // The wrapped blocks move inside the stack, so only the stack's own ID has to be new.
  const wrapped = children.flatMap((child) => subtree(child).ids);
  checkPlacement(found, stack, depth, wrapped);

  return updateAt(template, first.list, (current) => {
    const copy = [...(current as unknown[])];
    const entry = first.canvas ? { ...(entries[0] as object), block: stack } : stack;
    copy.splice(first.index, slots.length, entry);
    return copy;
  });
}

export type RemoveBlockArgs = { id: string };

/** Removes a block with everything in it; on a canvas, its item goes too. */
export function removeBlock(template: TemplateDocument, args: RemoveBlockArgs): TemplateDocument {
  const { trail } = findBlock(survey(template), args.id);
  const slot = slotOf(trail);
  const without = updateAt(template, slot.list, (list) =>
    (list as unknown[]).filter((_, i) => i !== slot.index),
  );
  // A container may need what it holds, such as a row with a width for each side.
  if (!validateTemplate(without).ok) {
    throw new CommandError('command.invalid_position', { id: args.id });
  }
  return without;
}
