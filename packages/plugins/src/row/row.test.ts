import { describe, expect, test } from 'bun:test';
import { type Block, build } from '@pageloom/core';
import fc from 'fast-check';
import { render, runsOf } from '../testing';

const { paragraph } = build;
const row = (children: Block[], options: object = {}) =>
  ({ id: 'r', t: 'row', children, ...options }) as never as Block;
const grid = (children: Block[], options: object = {}) =>
  ({ id: 'g', t: 'grid', children, ...options }) as never as Block;
const line = (id: string, value = id) => paragraph(value, { id });
const tall = (id: string, lines: number) =>
  ({
    id,
    t: 'stack',
    children: Array.from({ length: lines }, (_, i) => line(`${id}${i}`)),
  }) as never as Block;
const empty = (id: string) => ({ id, t: 'stack', children: [] }) as never as Block;
const all = (amount: number) => ({ top: amount, right: amount, bottom: amount, left: amount });
const boxOf = async (block: Block) => {
  const result = await render([block]);
  return result.pages[0]?.content[0]?.box;
};
const places = async (block: Block) =>
  ((await boxOf(block))?.children ?? []).map((child) => [child.x, child.width]);

describe('row', () => {
  test('shares its width equally, with gaps and padding', async () => {
    const block = row([line('a'), line('b'), line('c')], { gap: 4, padding: all(6) });
    // 200 wide, less 12 of padding and 8 of gaps.
    expect(await places(block)).toEqual([
      [6, 60],
      [70, 60],
      [134, 60],
    ]);
  });

  test('takes points and percentages first, and fills the rest', async () => {
    const block = row([line('a'), line('b'), line('c')], { gap: 10, widths: [40, '50%'] });
    expect(await places(block)).toEqual([
      [0, 40],
      [50, 90],
      [150, 50],
    ]);
  });

  test('gives an auto column what its content needs, no wider than there is room', async () => {
    const [short, rest] = await places(row([line('a', 'Total'), line('b')], { widths: ['auto'] }));
    expect(short?.[1]).toBeLessThan(40);
    expect((short?.[1] ?? 0) + (rest?.[1] ?? 0)).toBeCloseTo(200, 6);
    const long = 'several words that cannot all stand on one line of this page at once';
    const two = await places(row([line('a', long), line('b', long)], { widths: ['auto', 'auto'] }));
    expect((two[0]?.[1] ?? 0) + (two[1]?.[1] ?? 0)).toBeCloseTo(200, 6);
  });

  test('is as high as its highest child, and places the others down it', async () => {
    for (const [align, ys, same] of [
      ['stretch', [0, 0], true],
      ['start', [0, 0], false],
      ['end', [1, 0], false],
      ['center', [0.5, 0], false],
    ] as const) {
      const box = await boxOf(row([line('a'), tall('t', 3)], { align }));
      const [one, three] = box?.children ?? [];
      const spare = (three?.height ?? 0) - (box?.height ?? 0) / 3;
      expect(box?.height).toBeCloseTo(three?.height ?? 0, 6);
      expect(one?.height === three?.height).toBe(same);
      expect(one?.y).toBeCloseTo(ys[0] * spare, 4);
    }
  });

  test('moves to the next page whole, and refuses to be taller than one', async () => {
    const filler = ['x', 'y', 'z'].map((id) => line(id));
    const result = await render([...filler, row([tall('t', 3), line('b')])], {}, 80);
    expect(result.pages).toHaveLength(2);
    expect(runsOf(result, 1)).toHaveLength(4);
    await expect(render([row([tall('t', 9)])], {}, 60)).rejects.toThrow('render.block_too_tall');
  });

  test('refuses columns that do not fit, and settings it does not take', async () => {
    const two = [line('a'), line('b')];
    await expect(render([row(two, { widths: [150, 150] })])).rejects.toThrow('do not fit');
    await expect(render([row(two, { widths: ['100%'] })])).rejects.toThrow('do not fit');
    await expect(render([row(two, { gap: 300 })])).rejects.toThrow('do not fit');
    await expect(render([row(two, { columns: 2 })])).rejects.toThrow('r.columns');
    await expect(render([row(two, { allowSplit: true })])).rejects.toThrow('r.allowSplit');
  });
});

describe('grid', () => {
  test('fills its columns row by row, each row as high as its highest cell', async () => {
    const cells = [line('a'), tall('t', 3), line('b'), line('c')];
    const box = await boxOf(grid(cells, { columns: 2, gap: 4 }));
    const found = box?.children ?? [];
    expect(found.map((cell) => cell.x)).toEqual([0, 102, 0, 102]);
    expect(found[2]?.y).toBeCloseTo((found[1]?.height ?? 0) + 4, 6);
    expect(found[0]?.height).toBeCloseTo(found[1]?.height ?? 0, 6);
  });

  test('takes widths for its columns', async () => {
    const block = grid([line('a'), line('b'), line('c')], { widths: [50, 'fill'] });
    expect(await places(block)).toEqual([
      [0, 50],
      [50, 150],
      [0, 50],
    ]);
  });

  test('needs a count of columns that agrees with its widths', async () => {
    await expect(render([grid([line('a')])])).rejects.toThrow('g.columns');
    const both = grid([line('a')], { columns: 3, widths: [10, 'fill'] });
    await expect(render([both])).rejects.toThrow('g.columns');
  });

  test('takes cells from a repeat', async () => {
    const repeat = { id: 'each', t: 'repeat', binding: 'rows', children: [line('n', 'x')] };
    const result = await render([grid([repeat as never as Block], { columns: 3 })], {
      rows: [{}, {}, {}, {}],
    });
    const cells = result.pages[0]?.content[0]?.box.children ?? [];
    expect(cells.map((cell) => cell.id)).toEqual(['n~0', 'n~1', 'n~2', 'n~3']);
    expect(cells[3]?.y).toBeGreaterThan(0);
  });

  test('divides between rows and loses nothing, whatever its cells', async () => {
    const kind = fc.constantFrom('line', 'tall', 'empty');
    await fc.assert(
      fc.asyncProperty(
        fc.array(kind, { maxLength: 18 }),
        fc.integer({ min: 1, max: 4 }),
        fc.integer({ min: 0, max: 12 }),
        fc.integer({ min: 0, max: 10 }),
        fc.integer({ min: 0, max: 4 }),
        fc.integer({ min: 90, max: 160 }),
        async (kinds, columns, gap, space, before, height) => {
          const cells = kinds.map((found, i) =>
            found === 'line' ? line(`k${i}`) : found === 'tall' ? tall(`k${i}`, 3) : empty(`k${i}`),
          );
          const filler = Array.from({ length: before }, (_, i) => line(`f${i}`));
          const block = grid(cells, { columns, gap, padding: all(space) });
          const result = await render([...filler, block], {}, height);
          const expected = kinds.flatMap((found, i) =>
            found === 'line'
              ? [`k${i}`]
              : found === 'tall'
                ? [0, 1, 2].map((n) => `k${i}${n}`)
                : [],
          );
          const shown = result.pages.flatMap((_, page) => runsOf(result, page).map((r) => r.text));
          const wanted = [...filler.map((_, i) => `f${i}`), ...expected];
          expect(shown.sort()).toEqual(wanted.sort());
          for (const page of result.pages) {
            for (const { box } of page.content)
              expect(box.height).toBeLessThanOrEqual(height + 0.01);
          }
        },
      ),
      { seed: 53, numRuns: 120 },
    );
  });

  test('stands with a background behind its cells', async () => {
    const background = { kind: 'solid', color: '#eeeeee' };
    const result = await render([grid([line('a')], { columns: 1, background })]);
    expect(result.displayLists[0]?.commands.filter((c) => c.op === 'path')).toHaveLength(1);
  });
});

describe('auto widths', () => {
  const field = (path: string, id: string) => paragraph([build.field(path)], { id });
  const inner = (id: string, children: Block[], options: object = {}) =>
    ({ id, t: 'row', children, ...options }) as never as Block;

  test('hold rows and grids nested in them, by their own widths', async () => {
    const words = [line('a'), line('b', 'abcdefghijkl')];
    for (const block of [
      inner('in', words),
      inner('in', [line('a'), line('b')], { widths: [60, 60] }),
      inner('in', words, { widths: ['10%', 'fill'] }),
      grid([line('a'), line('b', 'abcdefghijkl')], { columns: 2 }),
    ]) {
      const outer = row([block, line('z')], { widths: ['auto', 'fill'] });
      await expect(render([outer])).resolves.toBeDefined();
    }
  });

  test('give nothing no room, and do not fail for it', async () => {
    const cases = [
      row([field('none', 'n'), line('b')], { widths: ['auto', 'fill'] }),
      row([empty('e'), line('b')], { widths: ['auto', 'fill'] }),
      grid([line('a'), line('b')], { widths: ['auto', 'auto', 'auto'] }),
    ];
    for (const block of cases) {
      await expect(render([block], { none: '' })).resolves.toBeDefined();
    }
  });

  test('size a table by what it holds, and none that is hidden', async () => {
    const table = (options: object) =>
      build.block({
        t: 'table',
        id: 't',
        binding: 'items',
        columns: [build.column('Qty', { path: 'q' })],
        ...options,
      });
    const long = 'a long note that would take the whole width of the page if it could';
    const beside = async (options: object, items: { q: string }[]) => {
      const outer = row([table(options), line('n', long)], { widths: ['auto', 'fill'] });
      const result = await render([outer], { items });
      return result.pages[0]?.content[0]?.box.children[0]?.width;
    };
    expect(await beside({}, [{ q: '1' }])).toBeLessThan(60);
    expect(await beside({ whenEmpty: 'hide' }, [])).toBe(0);
  });

  test('keep a header the same height on every page with page numbers', async () => {
    const number = paragraph(
      [{ r: 'pageNumber' }, build.text(' of '), { r: 'pageCount' }] as never,
      { id: 'num' },
    );
    const body = Array.from({ length: 20 }, (_, i) => line(`l${i}`));
    for (let words = 2; words < 24; words++) {
      const note = line('note', 'word '.repeat(words).trim());
      const footer = { default: [row([number, note], { widths: ['auto', 'fill'] })] };
      await expect(render(body, {}, 160, { footer })).resolves.toBeDefined();
    }
  });

  test('name the block at fault when measuring', async () => {
    const bad = paragraph('x', { id: 'bad', paragraph: { indent: { firstLine: 2, hanging: 2 } } });
    await expect(render([row([bad], { widths: ['auto'] })])).rejects.toThrow('(bad)');
  });

  test('limits the columns of a grid', async () => {
    await expect(render([grid([], { columns: 101 })])).rejects.toThrow('g.columns');
    await expect(render([grid([], { columns: 100 })])).resolves.toBeDefined();
  });
});
