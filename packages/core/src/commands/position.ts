// Where a block goes: next to another block, or at an index of a named list of blocks.
import type { Block, CanvasItem, Frame, TemplateDocument } from '../model/types';
import type { Trail } from '../model/walk';
import { checkValue } from './check';
import { CommandError } from './error';
import { findBlock, getAt, type Survey, updateAt } from './locate';

export type HeaderFooterVariant = 'default' | 'first' | 'even' | 'last';

/** A list of blocks, or of canvas items. */
export type Parent =
  | { section: string; area?: 'body' | 'underlay' | 'overlay' }
  | { section: string; area: 'header' | 'footer'; variant: HeaderFooterVariant }
  | { component: string }
  /** A container or canvas. The `else` slot belongs to `if` blocks. */
  | { block: string; slot?: 'children' | 'else' }
  /** An item of a list block. */
  | { block: string; item: number }
  /** A cell of a static table. */
  | { block: string; row: number; column: number };

/** `index` is counted in the list as it will receive the block; default at the end. */
export type Position = { before: string } | { after: string } | { parent: Parent; index?: number };

export type Placement = { frame?: Frame; pushDown?: boolean; locked?: boolean };

export type Target = {
  list: Trail;
  index: number;
  /** The number of blocks around a block placed here. */
  depth: number;
  canvas: boolean;
};

const AREAS = new Set(['body', 'underlay', 'overlay']);
const VARIANTS = new Set(['default', 'first', 'even', 'last']);
const CONTAINERS = new Set(['stack', 'row', 'grid', 'columns', 'repeat', 'if']);

const invalid = (parent: Parent) => new CommandError('command.invalid_position', { parent });

function parentList(
  template: TemplateDocument,
  found: Survey,
  parent: Parent,
): Omit<Target, 'index'> {
  if ('section' in parent) {
    const i = found.sections.get(parent.section);
    if (i === undefined) {
      throw new CommandError('command.unknown_target', { id: parent.section });
    }
    const area = parent.area ?? 'body';
    // Checked here: a wrong name would add an unknown property to the section.
    const variant = 'variant' in parent ? parent.variant : undefined;
    const banded = area === 'header' || area === 'footer';
    const known = banded
      ? variant !== undefined && VARIANTS.has(variant)
      : AREAS.has(area) && variant === undefined;
    if (!known) throw invalid(parent);
    const list: Trail =
      variant === undefined ? ['sections', i, area] : ['sections', i, area, variant];
    return { list, depth: 0, canvas: area === 'underlay' || area === 'overlay' };
  }
  if ('component' in parent) {
    if (!Object.hasOwn(template.components ?? {}, parent.component)) {
      throw new CommandError('command.unknown_target', { component: parent.component });
    }
    return { list: ['components', parent.component], depth: 0, canvas: false };
  }

  const { trail, depth } = findBlock(found, parent.block);
  const block = getAt(template, trail) as Block;
  const inside = (keys: Trail, canvas = false) => {
    if (!Array.isArray(getAt(block, keys)) && keys[0] !== 'else') throw invalid(parent);
    return { list: [...trail, ...keys], depth: depth + 1, canvas };
  };

  if ('item' in parent) {
    if (block.t !== 'list') throw invalid(parent);
    return inside(['items', parent.item]);
  }
  if ('row' in parent) {
    if (block.t !== 'table') throw invalid(parent);
    return inside(['rows', parent.row, parent.column, 'blocks']);
  }
  const slot = parent.slot ?? 'children';
  if (slot === 'else') {
    if (block.t !== 'if') throw invalid(parent);
    return inside(['else']);
  }
  if (block.t !== 'canvas' && !CONTAINERS.has(block.t)) throw invalid(parent);
  return inside(['children'], block.t === 'canvas');
}

export function resolvePosition(
  template: TemplateDocument,
  found: Survey,
  position: Position,
): Target {
  if ('parent' in position) {
    const target = parentList(template, found, position.parent);
    const length = (getAt(template, target.list) as unknown[] | null | undefined)?.length ?? 0;
    const index = position.index ?? length;
    if (!Number.isInteger(index) || index < 0 || index > length) {
      throw new CommandError('command.invalid_position', { index });
    }
    return { ...target, index };
  }
  const before = 'before' in position;
  const sibling = findBlock(found, before ? position.before : position.after);
  const { list, index, canvas } = slotOf(sibling.trail);
  return { list, index: before ? index : index + 1, depth: sibling.depth, canvas };
}

/** The list holding a block, and the block's index in it. */
export function slotOf(trail: Trail): { list: Trail; index: number; canvas: boolean } {
  // Only a canvas item holds its block under a key; every other block is an entry of a list.
  const canvas = trail.at(-1) === 'block';
  const end = canvas ? -2 : -1;
  return { list: trail.slice(0, end), index: trail.at(end) as number, canvas };
}

/** The entry to put in a list: the block itself, or a canvas item holding it. */
export function entryFor(target: Target, block: Block, placement: Placement): Block | CanvasItem {
  const { frame, pushDown, locked } = placement;
  if (!target.canvas) {
    if (frame !== undefined || pushDown !== undefined || locked !== undefined) {
      throw new CommandError('command.frame_not_allowed', { id: block.id });
    }
    return block;
  }
  if (frame === undefined) throw new CommandError('command.frame_required', { id: block.id });
  checkFrame(frame, pushDown);
  return {
    frame,
    block,
    ...(pushDown !== undefined && { pushDown }),
    ...(locked !== undefined && { locked }),
  };
}

function checkFrame(frame: Frame, pushDown: boolean | undefined): void {
  const entry = { frame, block: { id: 'x', t: 'horizontalRule' as const } };
  checkValue('Block', {
    id: 'y',
    t: 'canvas',
    height: 0,
    children: [pushDown === undefined ? entry : { ...entry, pushDown }],
  });
}

export function insertAt(
  template: TemplateDocument,
  target: Target,
  entry: Block | CanvasItem,
): TemplateDocument {
  return updateAt(template, target.list, (list) => {
    const copy = [...((list as unknown[] | null | undefined) ?? [])];
    copy.splice(target.index, 0, entry);
    return copy;
  });
}
