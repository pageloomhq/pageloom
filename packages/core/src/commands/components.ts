// Component commands (adr/0163): blocks kept once under a name and shown wherever an instance
// (`{ t: 'component', ref }`) stands. Instances are found by walking the template; IDs come from the caller.
import type { Block, TemplateDocument } from '../model/types';
import { validateTemplate } from '../model/validate';
import { walkTemplate } from '../model/walk';
import { checkValue } from './check';
import { CommandError } from './error';
import { checkPlacement, findBlock, getAt, subtree, survey, updateAt } from './locate';
import { slotOf } from './position';

/** The longest component name. */
export const MOST_COMPONENT_NAME = 60;

function checkName(template: TemplateDocument, name: string): void {
  const clean = name.trim();
  const control = [...name].some((char) => (char.codePointAt(0) ?? 0) < 0x20);
  if (clean !== name || clean.length === 0 || clean.length > MOST_COMPONENT_NAME || control) {
    throw new CommandError('command.invalid_value', { name });
  }
  if (Object.hasOwn(template.components ?? {}, name)) {
    throw new CommandError('command.duplicate_id', { component: name });
  }
}

function blocksOf(template: TemplateDocument, name: string): Block[] {
  const found = Object.hasOwn(template.components ?? {}, name)
    ? template.components?.[name]
    : undefined;
  if (!found) throw new CommandError('command.unknown_target', { component: name });
  return found;
}

/** The IDs of the instances of each component, in document order, components' own included. */
export function componentUses(template: TemplateDocument): Map<string, string[]> {
  const uses = new Map<string, string[]>(
    Object.keys(template.components ?? {}).map((name) => [name, []]),
  );
  walkTemplate(template, (node) => {
    if (node.kind !== 'Block' || node.value.t !== 'component') return;
    const { ref, id } = node.value as Block & { ref: string };
    uses.get(ref)?.push(id);
  });
  return uses;
}

export type CreateComponentArgs = {
  name: string;
  /** Blocks standing next to each other in one list, in any order; they move into the component. */
  ids: readonly string[];
  /** The ID of the instance that takes their place. */
  instanceId: string;
};

/** Makes a component of blocks side by side in the flow; an instance stands where they stood. */
export function createComponent(
  template: TemplateDocument,
  args: CreateComponentArgs,
): TemplateDocument {
  const { name, ids, instanceId } = args;
  checkName(template, name);
  const found = survey(template);
  const locations = ids.map((id) => findBlock(found, id));
  const slots = locations.map(({ trail }) => slotOf(trail)).sort((a, b) => a.index - b.index);
  const [first] = slots;
  const together =
    first !== undefined &&
    !first.canvas &&
    slots.every(
      (slot, i) =>
        slot.index === first.index + i &&
        slot.list.length === first.list.length &&
        slot.list.every((key, k) => key === first.list[k]),
    );
  if (!together) throw new CommandError('command.invalid_position', { ids });
  const list = getAt(template, first.list) as Block[];
  const moved = list.slice(first.index, first.index + slots.length);
  const instance = { id: instanceId, t: 'component', ref: name } as Block;
  checkValue('Block', instance);
  const depth = (locations[0] as { depth: number }).depth;
  // The moved blocks keep their IDs; only the instance's is new.
  checkPlacement(
    found,
    instance,
    depth,
    moved.flatMap((block) => subtree(block).ids),
  );
  const replaced = updateAt(template, first.list, (current) => {
    const copy = [...(current as Block[])];
    copy.splice(first.index, slots.length, instance);
    return copy;
  });
  const next = { ...replaced, components: { ...replaced.components, [name]: moved } };
  if (!validateTemplate(next).ok) throw new CommandError('command.invalid_position', { ids });
  return next;
}

export type RenameComponentArgs = { from: string; to: string };

/** Renames a component and every instance's reference to it; its place among the others stays. */
export function renameComponent(
  template: TemplateDocument,
  args: RenameComponentArgs,
): TemplateDocument {
  blocksOf(template, args.from);
  if (args.from === args.to) return template;
  checkName(template, args.to);
  const components = Object.fromEntries(
    Object.entries(template.components ?? {}).map(([name, blocks]) => [
      name === args.from ? args.to : name,
      blocks,
    ]),
  );
  let next: TemplateDocument = { ...template, components };
  const found = survey(next);
  for (const id of componentUses(template).get(args.from) ?? []) {
    next = updateAt(next, findBlock(found, id).trail, (block) => ({
      ...(block as Block),
      ref: args.to,
    }));
  }
  return next;
}

export type DeleteComponentArgs = { name: string };

/** Removes a component that no instance shows. */
export function deleteComponent(
  template: TemplateDocument,
  args: DeleteComponentArgs,
): TemplateDocument {
  blocksOf(template, args.name);
  const uses = componentUses(template).get(args.name) ?? [];
  if (uses.length > 0) throw new CommandError('command.invalid_position', { uses });
  const { [args.name]: _gone, ...rest } = template.components ?? {};
  return { ...template, components: rest };
}

export type DetachComponentArgs = {
  /** The instance to replace. */
  id: string;
  /** A new ID for each block copied, in document order. */
  newId(): string;
};

/** Puts a copy of the component's blocks, with new IDs, in place of one instance. */
export function detachComponent(
  template: TemplateDocument,
  args: DetachComponentArgs,
): TemplateDocument {
  const found = survey(template);
  const { trail, depth } = findBlock(found, args.id);
  const instance = getAt(template, trail) as Block;
  if (instance.t !== 'component')
    throw new CommandError('command.invalid_position', { id: args.id });
  const slot = slotOf(trail);
  const renumber = (value: unknown): unknown => {
    if (Array.isArray(value)) return value.map(renumber);
    if (!value || typeof value !== 'object') return value;
    const object = value as Record<string, unknown>;
    const isBlock = typeof object.t === 'string' && typeof object.id === 'string';
    const id = isBlock ? args.newId() : undefined;
    const out = Object.fromEntries(
      Object.entries(object).map(([key, child]) => [
        key,
        // Free JSON holds no blocks.
        key === 'meta' || key === 'props' ? child : renumber(child),
      ]),
    );
    if (id !== undefined) out.id = id;
    return out;
  };
  const copies = renumber(blocksOf(template, (instance as Block & { ref: string }).ref)) as Block[];
  for (const copy of copies) checkPlacement(found, copy, depth, [args.id]);
  if (slot.canvas) {
    // On a canvas the instance is one item: a single block takes its frame, several a stack.
    if (copies.length !== 1) throw new CommandError('command.invalid_position', { id: args.id });
    return updateAt(template, trail, () => copies[0]);
  }
  const next = updateAt(template, slot.list, (current) => {
    const copy = [...(current as Block[])];
    copy.splice(slot.index, 1, ...copies);
    return copy;
  });
  if (!validateTemplate(next).ok)
    throw new CommandError('command.invalid_position', { id: args.id });
  return next;
}
