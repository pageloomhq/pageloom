import { describe, expect, test } from 'bun:test';
import { type Block, build, type JsonValue } from '@pageloom/core';
import fc from 'fast-check';
import { render, runsOf } from '../testing';
import { keyValue } from '.';

const { text, field } = build;
const pair = (label: string, value: string) => ({ label: [text(label)], value: [text(value)] });
const list = (extra: object, layout = 'columns') =>
  ({ id: 'k', t: 'keyValue', layout, ...extra }) as never as Block;
const boxOf = async (block: Block, data: JsonValue = {}) => {
  const result = await render([block], data);
  return result.pages[0]?.content[0]?.box;
};
const shown = async (...args: Parameters<typeof render>) =>
  runsOf(await render(...args)).map((run) => run.text);

describe('key-value list', () => {
  test('sets labels in a column as wide as the longest, with values beside them', async () => {
    const box = await boxOf(list({ items: [pair('No', '1'), pair('Due date', 'Friday')] }));
    const [first, second] = box?.children ?? [];
    const [label, value] = first?.children ?? [];
    expect(label?.width).toBeLessThan(80);
    expect(value?.x).toBeCloseTo((label?.width ?? 0) + 8, 6);
    expect((value?.x ?? 0) + (value?.width ?? 0)).toBeCloseTo(200, 6);
    expect(second?.y).toBeCloseTo(first?.height ?? 0, 6);
  });

  test('takes a set label width, and gives long labels no more than half', async () => {
    const set = await boxOf(list({ labelWidth: 50, items: [pair('a', 'b')] }));
    expect(set?.children[0]?.children[0]?.width).toBe(50);
    const long = 'a label that goes on for far longer than half of the page is wide';
    const half = await boxOf(list({ items: [pair(long, 'v')] }));
    expect(half?.children[0]?.children[0]?.width).toBe(96);
  });

  test('puts labels on the right for right-to-left text', async () => {
    const block = list({ items: [pair('اسم', 'قيمة')], style: 'rtl' });
    const result = await render([block], {}, 600, {}, undefined, undefined, {
      rtl: { direction: 'rtl' },
    });
    const [label, value] = result.pages[0]?.content[0]?.box.children[0]?.children ?? [];
    expect(label?.x).toBeGreaterThan(value?.x ?? 0);
  });

  test('sets one line for each item when inline', async () => {
    const block = list({ items: [pair('Name:', 'Ada'), pair('City:', '')] }, 'inline');
    // A line does not keep the space it ends with.
    expect(await shown([block])).toEqual(['Name: Ada', 'City:']);
  });

  test('reads a bound list, and fields and marks in its own items', async () => {
    const data = { rows: [{ label: 'A', value: 1 }], who: 'Mira' };
    expect(await shown([list({ binding: 'rows' })], data)).toEqual(['A', '1']);
    const own = list({ items: [{ label: [text('By')], value: [field('who')] }] });
    expect(await shown([own], data)).toEqual(['By', 'Mira']);
    const inside = {
      id: 'r',
      t: 'repeat',
      binding: 'groups',
      children: [list({ binding: 'rows' })],
    };
    const groups = { groups: [{ rows: [{ label: 'x', value: 'y' }] }] };
    expect(await shown([inside as never as Block], groups)).toEqual(['x', 'y']);
  });

  test('refuses what it cannot show', async () => {
    await expect(render([list({})])).rejects.toThrow('k.items');
    await expect(render([list({ items: [], binding: 'x' })], { x: [] })).rejects.toThrow('k.items');
    await expect(render([list({ binding: 'x' })], { x: 1 })).rejects.toThrow('data.type');
    await expect(render([list({ binding: 'x' })], { x: [{ label: 'a' }] })).rejects.toThrow(
      'data.required',
    );
    const inline = list({ labelWidth: 10, items: [] }, 'inline');
    await expect(render([inline])).rejects.toThrow('k.labelWidth');
    const wide = list({ labelWidth: 200, items: [pair('a', 'b')] });
    await expect(render([wide])).rejects.toThrow('k.labelWidth');
  });

  test('takes no room for no items', async () => {
    expect((await boxOf(list({ items: [] })))?.height).toBe(0);
  });

  test('divides between items and loses none', async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.integer({ min: 1, max: 25 }),
        fc.integer({ min: 40, max: 150 }),
        fc.constantFrom('columns', 'inline'),
        async (count, height, layout) => {
          const items = Array.from({ length: count }, (_, i) => pair(`l${i}`, `v${i}`));
          const result = await render([list({ items }, layout)], {}, height);
          const found = result.pages.flatMap((_, page) => runsOf(result, page).map((r) => r.text));
          const expected = items.flatMap((_, i) =>
            layout === 'inline' ? [`l${i} v${i}`] : [`l${i}`, `v${i}`],
          );
          expect(found).toEqual(expected);
          for (const page of result.pages) {
            expect(page.content[0]?.box.height).toBeLessThanOrEqual(height + 0.01);
          }
        },
      ),
      { seed: 54, numRuns: 40 },
    );
  });

  test('sizes an auto column by its labels and values', async () => {
    const row = {
      id: 'r',
      t: 'row',
      widths: ['auto'],
      children: [list({ items: [pair('No', '1')] }), build.paragraph('rest', { id: 'p' })],
    };
    const box = await boxOf(row as never as Block);
    expect(box?.children[0]?.width).toBeLessThan(60);
  });

  test('gives a value whose word needs it more than half the width', async () => {
    const long = 'the reference to quote when paying';
    const items = [pair(long, 'ABCDEFGHIJKLMNOPQRST')];
    const box = await boxOf(list({ items }));
    const [label, value] = box?.children[0]?.children ?? [];
    expect(label?.width).toBeLessThan(96);
    expect((value?.x ?? 0) + (value?.width ?? 0)).toBeCloseTo(200, 6);
    const auto = (id: string) => ({ ...(list({ items }) as object), id }) as never as Block;
    const row = { id: 'r', t: 'row', widths: ['auto', 'auto'], children: [auto('a'), auto('b')] };
    await expect(render([row as never as Block])).rejects.toThrow('do not fit');
  });

  test('does not wrap a label when there is room for it', async () => {
    for (const label of ['Due date', 'Invoice number']) {
      const row = {
        id: 'r',
        t: 'row',
        widths: ['auto'],
        children: [list({ items: [pair(label, '1')] }), build.paragraph('x', { id: 'p' })],
      };
      const box = await boxOf(row as never as Block);
      expect(box?.children[0]?.children[0]?.children[0]?.lines).toHaveLength(1);
    }
  });

  test('puts its space and indents around the list, not around each item', async () => {
    const style = { spaced: { spaceBefore: 10, spaceAfter: 6, indent: { start: 5, end: 3 } } };
    const block = list({ items: [pair('a', 'b'), pair('c', 'd')], style: 'spaced' });
    const result = await render([block], {}, 600, {}, undefined, undefined, style);
    const box = result.pages[0]?.content[0]?.box;
    const [first, second] = box?.children ?? [];
    expect([first?.x, first?.y, first?.width]).toEqual([5, 10, 192]);
    expect(second?.y).toBeCloseTo(10 + (first?.height ?? 0), 6);
    expect(box?.height).toBeCloseTo(16 + 2 * (first?.height ?? 0), 6);
  });

  test('stands labels on the right for auto direction, by their first letter', async () => {
    const style = { any: { direction: 'auto' as const } };
    const lay = async (label: string) => {
      const block = list({ items: [pair(label, 'x')], style: 'any' });
      const result = await render([block], {}, 600, {}, undefined, undefined, style);
      const [l, v] = result.pages[0]?.content[0]?.box.children[0]?.children ?? [];
      return (l?.x ?? 0) > (v?.x ?? 0);
    };
    expect(await lay('اسم')).toBe(true);
    expect(await lay('Name')).toBe(false);
  });

  test('counts the items of every list against those of the document', async () => {
    const rows = Array.from({ length: 10_000 }, () => ({ label: '', value: '' }));
    const inside = {
      id: 'r',
      t: 'repeat',
      binding: 'groups',
      children: [list({ binding: '$root.rows' })],
    };
    const groups = Array.from({ length: 100 }, () => ({}));
    await expect(render([inside as never as Block], { rows, groups })).rejects.toThrow(
      'render.item_limit',
    );
    const many = Array.from({ length: 100_001 }, () => ({}));
    const one = build.block({
      t: 'table',
      id: 't',
      binding: 'rows',
      columns: [build.column('A', { path: 'a' })],
    });
    await expect(render([one], { rows: many })).rejects.toThrow('render.item_limit');
  });

  test('is built bound or with items, and names the data it reads', async () => {
    const bound = build.keyValue([], { id: 'b', binding: 'rows' });
    expect(await shown([bound], { rows: [{ label: 'a', value: 'b' }] })).toEqual(['a', 'b']);
    const own = {
      id: 'k',
      t: 'keyValue',
      layout: 'columns',
      items: [{ label: [text('By')], value: [field('who')] }],
    };
    expect(keyValue.dataPaths(own as never)).toEqual(['who']);
  });
});
