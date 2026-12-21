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

export type CanvasItemSettings = {
  pushDown?: boolean;
  locked?: boolean;
  textWrap?: boolean;
  /** The block ID of the item its text continues in; `null` ends the chain there (adr/0225). */
  flowInto?: string | null;
  /** Vertical text in the item's frame (adr/0227); `false` sets it across again. */
  vertical?: boolean;
};

/** Sets an item's push-down, lock, text wrap and linked frame; `false` or `null` removes them. */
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
    if (args.vertical !== undefined) {
      if (args.vertical) {
        const t = next.block.t;
        if (list.at(-1) === 'underlay' || list.at(-1) === 'overlay') {
          throw new CommandError('command.invalid_value', { vertical: true });
        }
        if (t !== 'paragraph' && t !== 'heading') {
          throw new CommandError('command.invalid_value', { vertical: true, block: t });
        }
        // Vertical text does not take part in linked frames.
        const items = getAt(template, list) as CanvasItem[];
        if (next.flowInto !== undefined || items.some((i) => i.flowInto === next.block.id)) {
          throw new CommandError('command.invalid_value', { vertical: true, linked: true });
        }
        next.writingMode = 'vertical-rl';
      } else delete next.writingMode;
    }
    if (args.flowInto !== undefined) {
      if (args.flowInto === null) delete next.flowInto;
      else {
        const items = getAt(template, list) as CanvasItem[];
        checkFlow(items, index, args.flowInto, list.at(-1));
        next.flowInto = args.flowInto;
      }
    }
    return next;
  });
}

/**
 * A linked frame (adr/0225): the item `into` names is another item of the same canvas, holding an
 * empty paragraph that no other item flows into, and the chain does not come back round.
 */
function checkFlow(items: CanvasItem[], index: number, into: string, area: unknown) {
  const self = items[index] as CanvasItem;
  const target = items.find((item) => item.block.id === into);
  const refuse = () => {
    throw new CommandError('command.invalid_value', { flowInto: into });
  };
  if (typeof into !== 'string' || area === 'underlay' || area === 'overlay') refuse();
  if (self.block.t !== 'paragraph' && self.block.t !== 'heading') refuse();
  if (!target || target === self) refuse();
  if (self.writingMode !== undefined || (target as CanvasItem).writingMode !== undefined) refuse();
  const block = (target as CanvasItem).block;
  if (block.t !== 'paragraph' || (block.runs ?? []).length > 0) refuse();
  if (items.some((item, i) => i !== index && item.flowInto === into)) refuse();
  // Following the chain from the target must not reach this item.
  const seen = new Set<string>([self.block.id]);
  for (let at: string | undefined = into; at; ) {
    if (seen.has(at)) refuse();
    seen.add(at);
    at = items.find((item) => item.block.id === at)?.flowInto;
  }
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
