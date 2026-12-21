// Canvas item commands for design mode (adr/0156): item settings, layer order (later items are drawn
// on top), and groups, which are canvases of fixed height standing on a canvas.
import type { Block, CanvasItem, Frame, TemplateDocument } from '../model/types';
import type { Trail } from '../model/walk';
import { checkValue } from './check';
import { CommandError } from './error';
import { findBlock, getAt, survey, updateAt } from './locate';
import { slotOf } from './position';

type Slot = { list: Trail; index: number; item: CanvasItem };

function itemSlot(template: TemplateDocument, id: string): Slot {
  const { trail } = findBlock(survey(template), id);
  const slot = slotOf(trail);
  if (!slot.canvas) throw new CommandError('command.invalid_position', { id, canvas: false });
  return {
    list: slot.list,
    index: slot.index,
    item: getAt(template, [...slot.list, slot.index]) as CanvasItem,
  };
}

const sameList = (a: Trail, b: Trail) =>
  a.length === b.length && a.every((step, i) => step === b[i]);

export type CanvasItemSettings = { pushDown?: boolean; locked?: boolean; textWrap?: boolean };

/** Sets an item's push-down, lock and text wrap; `false` removes them (all default to off). */
export function setCanvasItem(
  template: TemplateDocument,
  args: { id: string } & CanvasItemSettings,
): TemplateDocument {
  const { list, index } = itemSlot(template, args.id);
  return updateAt(template, [...list, index], (entry) => {
    const next = { ...(entry as CanvasItem) } as CanvasItem;
    for (const key of ['pushDown', 'locked'] as const) {
      const value = args[key];
      if (value === undefined) continue;
      if (typeof value !== 'boolean')
        throw new CommandError('command.invalid_value', { [key]: value });
      if (value) next[key] = true;
      else delete next[key];
    }
    // Text in other frames wraps around it (adr/0220); not on underlays and overlays, which stand on
    // every page.
    if (args.textWrap !== undefined) {
      if (typeof args.textWrap !== 'boolean')
        throw new CommandError('command.invalid_value', { textWrap: args.textWrap });
      const area = list.at(-1);
      if (area === 'underlay' || area === 'overlay')
        throw new CommandError('command.invalid_position', { id: args.id, textWrap: true });
      if (args.textWrap) next.textWrap = next.textWrap ?? {};
      else delete next.textWrap;
    }
    return next;
  });
}

export type LayerMove = 'front' | 'back' | 'forward' | 'backward';

/** Moves an item up or down the canvas's layers. Later items are drawn on top. */
export function reorderCanvasItem(
  template: TemplateDocument,
  args: { id: string; to: LayerMove },
): TemplateDocument {
  const { list, index } = itemSlot(template, args.id);
  const items = getAt(template, list) as CanvasItem[];
  const last = items.length - 1;
  const to =
    args.to === 'front'
      ? last
      : args.to === 'back'
        ? 0
        : Math.min(last, Math.max(0, index + (args.to === 'forward' ? 1 : -1)));
  if (to === index) return template;
  return updateAt(template, list, (entries) => {
    const next = [...(entries as CanvasItem[])];
    const [moved] = next.splice(index, 1);
    next.splice(to, 0, moved as CanvasItem);
    return next;
  });
}

const round = (value: number) => Math.round(value * 1000) / 1000;

/**
 * Groups items of one canvas into a canvas of fixed height (`groupId`) framing them all, at the layer
 * of the topmost item; their frames become relative to it. Rotated items cannot be grouped.
 */
export function groupCanvasItems(
  template: TemplateDocument,
  args: { ids: readonly string[]; groupId: string },
): TemplateDocument {
  const ids = [...new Set(args.ids)];
  if (ids.length < 2) throw new CommandError('command.invalid_value', { ids: args.ids });
  if (survey(template).blocks.has(args.groupId))
    throw new CommandError('command.duplicate_id', { id: args.groupId });
  const slots = ids.map((id) => itemSlot(template, id));
  const [first] = slots as [Slot];
  if (!slots.every((slot) => sameList(slot.list, first.list)))
    throw new CommandError('command.invalid_position', { ids, sameCanvas: false });
  if (slots.some((slot) => (slot.item.frame.rotation ?? 0) !== 0))
    throw new CommandError('command.invalid_value', { ids, rotated: true });
  const frames = slots.map((slot) => slot.item.frame);
  const x = Math.min(...frames.map((f) => f.x));
  const y = Math.min(...frames.map((f) => f.y));
  const w = Math.max(...frames.map((f) => f.x + f.w)) - x;
  const h = Math.max(...frames.map((f) => f.y + f.h)) - y;
  const ordered = [...slots].sort((a, b) => a.index - b.index);
  const group: Block = {
    id: args.groupId,
    t: 'canvas',
    height: round(h),
    children: ordered.map(({ item }) => ({
      ...item,
      frame: { ...item.frame, x: round(item.frame.x - x), y: round(item.frame.y - y) },
    })),
  } as Block;
  const entry: CanvasItem = { frame: { x, y, w: round(w), h: round(h) }, block: group };
  checkValue('Block', { id: '_', t: 'canvas', height: 0, children: [entry] });
  const top = (ordered.at(-1) as Slot).index;
  const taken = new Set(ordered.map((slot) => slot.index));
  return updateAt(template, first.list, (entries) =>
    (entries as CanvasItem[]).flatMap((item, i) =>
      i === top ? [entry] : taken.has(i) ? [] : [item],
    ),
  );
}

/** Puts a group's items back on the canvas it stands on, in its place in the layers. */
export function ungroupCanvasItems(
  template: TemplateDocument,
  args: { id: string },
): TemplateDocument {
  const { list, index, item } = itemSlot(template, args.id);
  const group = item.block;
  if (group.t !== 'canvas' || typeof group.height !== 'number')
    throw new CommandError('command.invalid_value', { id: args.id, group: false });
  const origin: Frame = item.frame;
  const children = (group.children as CanvasItem[]).map((child) => ({
    ...child,
    frame: {
      ...child.frame,
      x: round(child.frame.x + origin.x),
      y: round(child.frame.y + origin.y),
    },
  }));
  return updateAt(template, list, (entries) =>
    (entries as CanvasItem[]).flatMap((entry, i) => (i === index ? children : [entry])),
  );
}
