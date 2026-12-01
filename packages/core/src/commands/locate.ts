// Finds blocks wherever they sit, and rebuilds only the objects on the way to a change.
import { LIMITS } from '../model/limits';
import type { Block, TemplateDocument } from '../model/types';
import { type Trail, walkBlock, walkTemplate } from '../model/walk';
import { CommandError } from './error';

export type Location = {
  trail: Trail;
  /** The number of blocks around the block. */
  depth: number;
};

export type Survey = {
  blocks: Map<string, Location>;
  /** Section indexes by ID. */
  sections: Map<string, number>;
  /** All blocks, counting any that share an ID. */
  count: number;
};

export function survey(template: TemplateDocument): Survey {
  const result: Survey = {
    blocks: new Map(),
    sections: new Map(template.sections.map((section, i) => [section.id, i])),
    count: 0,
  };
  walkTemplate(template, (node, _path, scope, trail) => {
    if (node.kind !== 'Block') return;
    result.count += 1;
    // With a repeated ID, which the linter reports, the first block is the one meant.
    if (!result.blocks.has(node.value.id)) {
      result.blocks.set(node.value.id, { trail: [...trail], depth: scope.depth });
    }
  });
  return result;
}

export function findBlock(found: Survey, id: string): Location {
  const location = found.blocks.get(id);
  if (!location) throw new CommandError('command.unknown_target', { id });
  return location;
}

export type Subtree = {
  ids: string[];
  /** The most blocks inside one another, counting the root. */
  depth: number;
};

export function subtree(block: Block): Subtree {
  const result: Subtree = { ids: [], depth: 0 };
  walkBlock(block, (node, _path, scope) => {
    if (node.kind !== 'Block') return;
    result.ids.push(node.value.id);
    result.depth = Math.max(result.depth, scope.depth + 1);
  });
  return result;
}

/**
 * Throws unless a valid block may be placed at a depth: its IDs are new and the template stays
 * within its limits. `replaced` lists the IDs of blocks that leave the template as it arrives.
 */
export function checkPlacement(
  found: Survey,
  block: Block,
  depth: number,
  replaced: readonly string[] = [],
): void {
  const added = subtree(block);
  const removed = new Set(replaced);
  const own = new Set<string>();
  for (const id of added.ids) {
    const taken = found.sections.has(id) || (found.blocks.has(id) && !removed.has(id));
    if (taken || own.has(id)) throw new CommandError('command.duplicate_id', { id });
    own.add(id);
  }
  const count = found.count + added.ids.length - replaced.length;
  if (depth + added.depth > LIMITS.blockDepth || count > LIMITS.blocks) {
    throw new CommandError('command.invalid_value', { limit: true });
  }
}

export function getAt(value: unknown, trail: Trail): unknown {
  let current = value;
  for (const key of trail) {
    current = (current as Record<string | number, unknown> | undefined)?.[key];
  }
  return current;
}

/**
 * A copy of `value` with the part at `trail` replaced. Everything off the trail is shared with the
 * input. Missing objects on the way are created.
 */
export function updateAt<T>(value: T, trail: Trail, change: (part: unknown) => unknown): T {
  const [key, ...rest] = trail;
  if (key === undefined) return change(value) as T;
  if (Array.isArray(value)) {
    const copy = [...value];
    copy[key as number] = updateAt(copy[key as number], rest, change);
    return copy as T;
  }
  const object = (value ?? {}) as Record<string, unknown>;
  const child = Object.hasOwn(object, key) ? object[key] : undefined;
  // A computed key keeps a name such as `__proto__` an ordinary property.
  return { ...object, [key]: updateAt(child, rest, change) } as T;
}
