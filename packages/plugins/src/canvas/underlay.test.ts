// A section's underlay and overlay, which the engine sets by their frames on every page.
import { describe, expect, test } from 'bun:test';
import { type Block, build } from '@pageloom/core';
import { render, runsOf } from '../testing';

const { paragraph, text, pageNumber, pageCount } = build;
const item = (block: Block, y = 0, x = 0, w = 200, h = 20) => ({
  frame: { x, y, w, h },
  block,
});
const line = (id: string, value = id) => paragraph(value, { id });
const rect = {
  id: 'r',
  t: 'shape',
  kind: 'rect',
  stroke: { width: 1, paint: { kind: 'solid', color: '#000000' } },
} as never as Block;
const rows = Array.from({ length: 12 }, (_, i) => line(`b${i}`));
const set = (settings: object, body: Block[] = [line('body')], data = {}, height = 600) =>
  render(body, data, height, settings as never);

describe('underlay and overlay', () => {
  test('stand where their frames say on every page, under and over the content', async () => {
    const settings = { underlay: [item(rect, 3, 4, 30, 40)], overlay: [item(line('o'), 50, 60)] };
    const result = await set(settings, rows, {}, 80);
    expect(result.pages.length).toBeGreaterThan(1);
    for (const [i, page] of result.pages.entries()) {
      expect(page.underlay.map((box) => [box.x, box.y, box.height])).toEqual([[4, 3, 40]]);
      expect(page.overlay.map((box) => [box.x, box.y])).toEqual([[60, 50]]);
      const ops = (result.displayLists[i]?.commands ?? []).map((c) =>
        c.op === 'beginTag' ? c.role : c.op,
      );
      // The underlay is drawn first and the overlay last, both outside the reading order.
      expect(ops.slice(0, 3)).toEqual(['Artifact', 'path', 'endTag']);
      expect(ops.slice(-1)).toEqual(['endTag']);
    }
    // The content does not move to make room.
    const without = await set({}, rows, {}, 80);
    expect(result.pages.length).toBe(without.pages.length);
  });

  test('show the number of each page', async () => {
    const numbered = {
      id: 'n',
      t: 'paragraph',
      runs: [pageNumber(), text('/'), pageCount()],
    } as never as Block;
    const result = await set({ overlay: [item(numbered)] }, rows, {}, 80);
    const last = result.pages.length - 1;
    const read = (page: number) => JSON.stringify(runsOf(result, page).at(-1));
    expect(last).toBeGreaterThan(0);
    expect(read(0)).not.toBe(read(last));
  });

  test('leave out what shows nothing, and take one block each', async () => {
    const hidden = { id: 'h', t: 'if', when: 'false', children: [line('no')] } as never as Block;
    const result = await set({ underlay: [item(hidden), item(line('u'))] });
    expect(result.pages[0]?.underlay.map((box) => box.id)).toEqual(['u']);
    const many = { id: 'm', t: 'repeat', binding: 'rows', children: [line('x')] } as never as Block;
    await expect(set({ overlay: [item(many)] }, [line('body')], { rows: [1, 2] })).rejects.toThrow(
      'put several in a stack',
    );
    await expect(
      set({ overlay: [item(many)] }, [line('body')], { rows: [1] }),
    ).resolves.toBeDefined();
  });

  test('refuse what they cannot do, and blocks of unknown types also when hidden', async () => {
    const turned = { frame: { x: 0, y: 0, w: 1, h: 1, rotation: 400 }, block: line('t') };
    const cases = [
      [{ underlay: [{ ...item(line('p')), pushDown: true }] }, 'underlay[0].pushDown'],
      [{ overlay: [turned] }, 'overlay[0].frame.rotation'],
      [{ overlay: Array.from({ length: 2001 }, (_, i) => item(line(`i${i}`))) }, 'overlay'],
    ] as const;
    for (const [settings, at] of cases) {
      await expect(set(settings)).rejects.toMatchObject({
        errors: [expect.objectContaining({ path: `sections[0].${at}` })],
      });
    }
    const unknown = {
      id: 'u',
      t: 'if',
      when: 'false',
      children: [{ id: 'q', t: 'address', binding: 'x', lines: 'auto' }],
    };
    await expect(set({ underlay: [item(unknown as never as Block)] })).rejects.toThrow();
  });

  test('turn an item about its centre, with no links or anchors inside', async () => {
    const turned = { frame: { x: 100, y: 200, w: 300, h: 40, rotation: -45 }, block: line('t') };
    const result = await set({ overlay: [turned] });
    const commands = result.displayLists[0]?.commands ?? [];
    const at = commands.findIndex((c) => c.op === 'transform');
    expect(commands[at - 1]).toEqual({ op: 'save' });
    const m = (commands[at] as { m: [number, number, number, number, number, number] }).m;
    expect(m.slice(0, 4)).toEqual([0.707107, -0.707107, 0.707107, 0.707107]);
    // The centre (250, 220) stays where it is.
    expect(m[0] * 250 + m[2] * 220 + m[4]).toBeCloseTo(250, 3);
    expect(m[1] * 250 + m[3] * 220 + m[5]).toBeCloseTo(220, 3);
  });

  test('refuse rules on breaking between pages, which they would lose', async () => {
    const broken = { ...line('p'), breakBefore: 'page' } as never as Block;
    await expect(set({ underlay: [item(broken)] })).rejects.toMatchObject({
      errors: [expect.objectContaining({ path: 'p.breakBefore' })],
    });
  });

  test('cannot be as high as the page', async () => {
    const whole = { id: 'w', t: 'canvas', height: 'page', children: [] } as never as Block;
    await expect(set({ underlay: [item(whole)] })).rejects.toThrow('as high as the page');
  });

  test('hold links that lead into the body', async () => {
    const linked = paragraph([text('go', { link: '#body' })], { id: 'l' }) as Block;
    const result = await set({ overlay: [item(linked)] });
    const ops = (result.displayLists[0]?.commands ?? []).map((c) => c.op);
    expect(ops).toContain('link');
  });
});
