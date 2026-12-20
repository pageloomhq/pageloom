import { describe, expect, test } from 'bun:test';
import { type Block, build, type JsonValue } from '@pageloom/core';
import fc from 'fast-check';
import { render, runsOf } from '../testing';

const { paragraph, field, text } = build;
const stack = (children: Block[], options: object = {}, id = 's') =>
  ({ id, t: 'stack', children, ...options }) as never as Block;
const line = (id: string) => paragraph(id, { id });
const all = (amount: number) => ({ top: amount, right: amount, bottom: amount, left: amount });
const grey = { kind: 'solid', color: '#808080' };
const shown = async (...args: Parameters<typeof render>) =>
  runsOf(await render(...args)).map((run) => run.text);
const boxOf = async (block: Block, data: JsonValue = {}) => {
  const result = await render([block], data);
  const box = result.pages[0]?.content[0]?.box;
  return { result, box };
};

describe('stack', () => {
  test('sets its children one under another, with padding and gaps', async () => {
    const { box } = await boxOf(stack([line('a'), line('b')], { gap: 5, padding: all(10) }));
    const [a, b] = box?.children ?? [];
    expect([a?.x, a?.y, a?.width]).toEqual([10, 10, 180]);
    expect(b?.y).toBeCloseTo(10 + (a?.height ?? 0) + 5, 6);
    expect(box?.height).toBeCloseTo((b?.y ?? 0) + (b?.height ?? 0) + 10, 6);
  });

  test('draws its background and the sides of its border before what it holds', async () => {
    const border = { top: { width: 2, paint: grey }, left: { width: 4, paint: grey } };
    const { result } = await boxOf(stack([line('a')], { background: grey, border }));
    const commands = result.displayLists[0]?.commands ?? [];
    const paths = commands.flatMap((c) => (c.op === 'path' ? [c] : []));
    expect(paths.map((path) => path.stroke?.width)).toEqual([undefined, 2, 4]);
    expect(paths[1]?.path.segments[0]).toEqual(['M', 10, 11]);
    expect(commands.findIndex((c) => c.op === 'path')).toBeLessThan(
      commands.findIndex((c) => c.op === 'text'),
    );
  });

  test('fills its box with a linear gradient along its CSS angle', async () => {
    const stops = [
      { at: 0, color: '#ffffff' },
      { at: 1, color: '#000000' },
    ];
    const background = { kind: 'linear', angle: 90, stops };
    const { result, box } = await boxOf(stack([line('a')], { background }));
    const fill = result.displayLists[0]?.commands.flatMap((c) =>
      c.op === 'path' ? [c.fill] : [],
    )[0];
    const middle = (box?.y ?? 0) + (box?.height ?? 0) / 2;
    expect(fill).toMatchObject({
      kind: 'linear',
      from: { x: 10, y: middle },
      to: { x: 10 + (box?.width ?? 0), y: middle },
      stops: [
        { at: 0, color: [1, 1, 1] },
        { at: 1, color: [0, 0, 0] },
      ],
    });
  });

  test('rounds its background and draws a like border as one rounded line', async () => {
    const edge = { width: 2, paint: grey };
    const border = { top: edge, right: edge, bottom: edge, left: edge };
    const block = stack([line('a')], { background: grey, border, cornerRadius: 6 });
    const { result } = await boxOf(block);
    const paths = (result.displayLists[0]?.commands ?? []).flatMap((c) =>
      c.op === 'path' ? [c] : [],
    );
    expect(paths).toHaveLength(2);
    const curves = (i: number) => paths[i]?.path.segments.filter(([kind]) => kind === 'C');
    expect(curves(0)).toHaveLength(4);
    expect(curves(1)).toHaveLength(4);
    // The line is centred one point inside the edge, with its corner one point smaller.
    expect(paths[1]?.path.segments[0]).toEqual(['M', 10 + 1 + 5, 10 + 1]);
    const uneven = { ...border, left: { width: 4, paint: grey } };
    await expect(render([stack([line('a')], { border: uneven, cornerRadius: 6 })])).rejects.toThrow(
      'cornerRadius',
    );
  });

  test('draws itself and what it holds at its opacity, times any opacity inside', async () => {
    const inner = stack([line('a')], { opacity: 0.5 }, 'in');
    const { result } = await boxOf(stack([inner], { background: grey, opacity: 0.8 }));
    const commands = result.displayLists[0]?.commands ?? [];
    const ops = commands.flatMap((c) => (['save', 'restore', 'opacity'].includes(c.op) ? [c] : []));
    expect(ops).toEqual([
      { op: 'save' },
      { op: 'opacity', value: 0.8 },
      { op: 'save' },
      { op: 'opacity', value: 0.4 },
      { op: 'restore' },
      { op: 'restore' },
    ]);
    const text = commands.findIndex((c) => c.op === 'text');
    expect(commands.findIndex((c) => c.op === 'opacity' && c.value === 0.4)).toBeLessThan(text);
  });

  test('holds conditions, repeats and components, each copy reading its item', async () => {
    const rows = [{ name: 'x' }, { name: 'y' }];
    const named = paragraph([field('name'), text(':'), field('$index')], { id: 'n' });
    const repeat = { id: 'r', t: 'repeat', binding: 'rows', children: [stack([named], {}, 'in')] };
    const when = { id: 'c', t: 'if', when: 'false', children: [line('no')], else: [line('yes')] };
    const body = [stack([when as never as Block, repeat as never as Block], {}, 'outer')];
    expect(await shown(body, { rows })).toEqual(['yes', 'x:0', 'y:1']);
    const inRepeat = {
      id: 'r2',
      t: 'repeat',
      binding: 'rows',
      children: [stack([paragraph([field('name')], { id: 'p' })])],
    };
    expect(await shown([inRepeat as never as Block], { rows })).toEqual(['x', 'y']);
  });

  test('links to blocks inside it, in the same copy', async () => {
    const inside = stack([paragraph([text('go', { link: '#end' })], { id: 'go' }), line('end')]);
    const repeat = { id: 'r', t: 'repeat', binding: 'rows', children: [inside] };
    const result = await render([repeat as never as Block], { rows: [{}, {}] });
    const targets = result.displayLists.flatMap((list) =>
      list.commands.flatMap((c) =>
        c.op === 'link' && 'blockId' in c.target ? [c.target.blockId] : [],
      ),
    );
    expect(targets).toEqual(['end~0', 'end~1']);
  });

  test('divides between children, each part with its padding, and loses none', async () => {
    const ids = Array.from({ length: 30 }, (_, i) => `l${i}`);
    const block = stack(ids.map(line), { gap: 3, padding: all(6), background: grey });
    const result = await render([block], {}, 100);
    expect(result.pages.length).toBeGreaterThan(2);
    for (const page of result.pages) {
      const box = page.content[0]?.box;
      const [first] = box?.children ?? [];
      const last = box?.children.at(-1);
      expect(first?.y).toBeCloseTo(6, 6);
      expect(box?.height).toBeCloseTo((last?.y ?? 0) + (last?.height ?? 0) + 6, 6);
      expect(box?.height).toBeLessThanOrEqual(100.001);
    }
    expect(
      runsOf(result, 0).concat(...result.pages.slice(1).map((_, i) => runsOf(result, i + 1))),
    ).toHaveLength(30);
  });

  test('never loses or repeats a child, whatever the sizes', async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.integer({ min: 1, max: 20 }),
        fc.integer({ min: 0, max: 20 }),
        fc.integer({ min: 0, max: 10 }),
        fc.integer({ min: 60, max: 200 }),
        async (count, gap, space, height) => {
          const ids = Array.from({ length: count }, (_, i) => `l${i}`);
          const result = await render(
            [stack(ids.map(line), { gap, padding: all(space) })],
            {},
            height,
          );
          const found = result.pages.flatMap((_, page) =>
            runsOf(result, page).map((run) => run.text),
          );
          expect(found).toEqual(ids);
        },
      ),
      { seed: 51, numRuns: 40 },
    );
  });

  test('is checked inside: flow settings, styles and unknown types', async () => {
    const forced = paragraph('a', { id: 'a', breakBefore: 'page' });
    await expect(render([stack([forced])])).rejects.toThrow('a.breakBefore');
    await expect(render([stack([line('a')], { align: 'center' })])).rejects.toThrow('s.align');
    const pattern = { kind: 'linear', angle: 0, stops: [] };
    await expect(render([stack([line('a')], { background: pattern })])).rejects.toThrow();
    const hidden = {
      id: 'c',
      t: 'if',
      when: 'false',
      children: [{ id: 'q', t: 'address', binding: 'x', lines: 'auto' }],
    };
    await expect(render([stack([hidden as never as Block])])).rejects.toThrow(
      'template.block_type',
    );
  });

  test('works in a header', async () => {
    const header = { default: [stack([line('top'), line('below')])] };
    expect(await shown([line('body')], {}, 600, { header })).toEqual(['top', 'below', 'body']);
  });

  const empty = (id: string) => stack([], {}, id);
  const tall = (id: string) => stack([line(`${id}a`), line(`${id}b`), line(`${id}c`)], {}, id);

  test('moves to the next page rather than divide after an empty child', async () => {
    const filler = ['x', 'y', 'z'].map(line);
    const block = stack([empty('none'), tall('t')], { padding: all(4) });
    const result = await render([...filler, block], {}, 80);
    expect(result.pages).toHaveLength(2);
    expect(runsOf(result, 1).map((run) => run.text)).toEqual(['ta', 'tb', 'tc']);
  });

  test('adds no page for the empty children at its end', async () => {
    const block = stack([line('a'), line('b'), empty('none')], { gap: 10, padding: all(4) });
    const result = await render([block], {}, 50);
    expect(result.pages.length).toBe(1);
  });

  test('loses nothing and shows no empty part, whatever its children', async () => {
    const child = fc.constantFrom('line', 'tall', 'empty');
    await fc.assert(
      fc.asyncProperty(
        fc.array(child, { minLength: 1, maxLength: 12 }),
        fc.integer({ min: 0, max: 5 }),
        fc.integer({ min: 0, max: 12 }),
        fc.integer({ min: 0, max: 10 }),
        fc.integer({ min: 90, max: 160 }),
        async (kinds, before, gap, space, height) => {
          const made = kinds.map((kind, i) =>
            kind === 'line' ? line(`k${i}`) : kind === 'tall' ? tall(`k${i}`) : empty(`k${i}`),
          );
          const filler = Array.from({ length: before }, (_, i) => line(`f${i}`));
          const block = stack(made, { gap, padding: all(space) });
          const result = await render([...filler, block], {}, height);
          const expected = kinds.flatMap((kind, i) =>
            kind === 'line'
              ? [`k${i}`]
              : kind === 'tall'
                ? ['a', 'b', 'c'].map((p) => `k${i}${p}`)
                : [],
          );
          const pages = result.pages.map((_, page) => runsOf(result, page).map((run) => run.text));
          expect(pages.flat()).toEqual([...filler.map((_, i) => `f${i}`), ...expected]);
          // Only a stack with nothing in it at all may leave a page without text.
          if (expected.length > 0) {
            for (const page of pages) expect(page.length).toBeGreaterThan(0);
          }
        },
      ),
      { seed: 52, numRuns: 150 },
    );
  });

  test('reports a child taller than a page, and moves whole if asked to', async () => {
    const huge = stack([tall('t')]);
    await expect(render([huge], {}, 30)).rejects.toThrow('render.block_too_tall');
    const whole = stack([line('a'), line('b'), line('c')], { keepTogether: true });
    const result = await render([line('x'), line('y'), whole], {}, 60);
    expect(result.pages.map((_, page) => runsOf(result, page).length)).toEqual([2, 3]);
  });

  test('refuses a dash that cannot be drawn', async () => {
    for (const dash of [[0], [0, 0]]) {
      const border = { top: { width: 1, paint: grey, dash } };
      await expect(render([stack([line('a')], { border })])).rejects.toThrow('s.border.top.dash');
    }
  });

  test('leaves out a border wider than its box', async () => {
    const border = { bottom: { width: 10, paint: grey } };
    const { result } = await boxOf(stack([], { border }));
    expect(result.displayLists[0]?.commands.filter((c) => c.op === 'path')).toEqual([]);
  });
});
