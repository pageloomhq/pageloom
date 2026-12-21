import { describe, expect, test } from 'bun:test';
import type { Block, CanvasItem, TemplateDocument } from '../model/types';
import { validateTemplate } from '../model/validate';
import { moveBlock } from './blocks';
import { groupCanvasItems, reorderCanvasItem, setCanvasItem, ungroupCanvasItems } from './canvas';

const rule = (id: string): Block => ({ id, t: 'horizontalRule' }) as Block;
const item = (id: string, x: number, y: number, w = 20, h = 10): CanvasItem => ({
  frame: { x, y, w, h },
  block: rule(id),
});
const doc = (items: CanvasItem[]): TemplateDocument => ({
  formatVersion: 2,
  fonts: [{ id: 'body', family: 'Noto Sans', source: 'builtin' }],
  sections: [
    {
      id: 's',
      page: { size: 'A4', margins: { top: 36, right: 36, bottom: 36, left: 36 } },
      body: [{ id: 'c', t: 'canvas', height: 'page', children: items } as Block],
    },
  ],
});
const items = (t: TemplateDocument) =>
  (t.sections[0]?.body[0] as unknown as { children: CanvasItem[] } | undefined)?.children ?? [];
const ids = (t: TemplateDocument) => items(t).map((entry) => entry.block.id);

describe('canvas items', () => {
  test('lock and push-down are set and removed; a move keeps them', () => {
    let t = setCanvasItem(doc([item('a', 0, 0)]), { id: 'a', locked: true, pushDown: true });
    expect(items(t)[0]).toMatchObject({ locked: true, pushDown: true });
    t = moveBlock(t, {
      id: 'a',
      to: { parent: { block: 'c' }, index: 0 },
      frame: { x: 5, y: 5, w: 20, h: 10 },
    });
    expect(items(t)[0]).toMatchObject({ locked: true, pushDown: true, frame: { x: 5 } });
    t = setCanvasItem(t, { id: 'a', locked: false });
    expect('locked' in (items(t)[0] as object)).toBe(false);
    expect(validateTemplate(t).ok).toBe(true);
  });

  test('text wrap is set and removed, and refused on an underlay item', () => {
    let t = setCanvasItem(doc([item('a', 0, 0)]), { id: 'a', textWrap: true });
    expect(items(t)[0]?.textWrap).toEqual({});
    expect(validateTemplate(t).ok).toBe(true);
    t = setCanvasItem(t, { id: 'a', textWrap: false });
    expect('textWrap' in (items(t)[0] as object)).toBe(false);
    const layered = doc([]);
    const section = layered.sections[0] as unknown as { underlay: CanvasItem[] };
    section.underlay = [item('u', 0, 0)];
    expect(() => setCanvasItem(layered, { id: 'u', textWrap: true })).toThrow();
  });

  test('layers: to front, back, one step', () => {
    const t = doc([item('a', 0, 0), item('b', 0, 0), item('c2', 0, 0)]);
    expect(ids(reorderCanvasItem(t, { id: 'a', to: 'front' }))).toEqual(['b', 'c2', 'a']);
    expect(ids(reorderCanvasItem(t, { id: 'c2', to: 'back' }))).toEqual(['c2', 'a', 'b']);
    expect(ids(reorderCanvasItem(t, { id: 'b', to: 'forward' }))).toEqual(['a', 'c2', 'b']);
    expect(reorderCanvasItem(t, { id: 'a', to: 'backward' })).toBe(t);
  });

  test('a group frames its items at the topmost layer; ungrouping puts them back', () => {
    const t = doc([item('a', 10, 20), item('x', 0, 0), item('b', 50, 40, 30, 15)]);
    const grouped = groupCanvasItems(t, { ids: ['b', 'a'], groupId: 'g' });
    expect(ids(grouped)).toEqual(['x', 'g']);
    const group = items(grouped)[1] as CanvasItem;
    expect(group.frame).toEqual({ x: 10, y: 20, w: 70, h: 35 });
    expect(group.block).toMatchObject({ t: 'canvas', height: 35 });
    const inner = (group.block as unknown as { children: CanvasItem[] }).children;
    expect(inner.map((i) => [i.block.id, i.frame.x, i.frame.y])).toEqual([
      ['a', 0, 0],
      ['b', 40, 20],
    ]);
    expect(validateTemplate(grouped).ok).toBe(true);
    const back = ungroupCanvasItems(grouped, { id: 'g' });
    expect(ids(back)).toEqual(['x', 'a', 'b']);
    expect(items(back).map((i) => i.frame)).toEqual([
      { x: 0, y: 0, w: 20, h: 10 },
      { x: 10, y: 20, w: 20, h: 10 },
      { x: 50, y: 40, w: 30, h: 15 },
    ]);
  });

  test('groups need two items of one canvas, unrotated, and a new id', () => {
    const t = doc([
      item('a', 0, 0),
      { ...item('r', 0, 0), frame: { x: 0, y: 0, w: 5, h: 5, rotation: 10 } },
    ]);
    expect(() => groupCanvasItems(t, { ids: ['a'], groupId: 'g' })).toThrow();
    expect(() => groupCanvasItems(t, { ids: ['a', 'r'], groupId: 'g' })).toThrow();
    expect(() => groupCanvasItems(t, { ids: ['a', 'r'], groupId: 'a' })).toThrow();
    expect(() => ungroupCanvasItems(t, { id: 'a' })).toThrow();
  });
});
