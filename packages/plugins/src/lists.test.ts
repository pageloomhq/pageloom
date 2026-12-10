import { describe, expect, test } from 'bun:test';
import { type Block, build, type ListStyle, type Run } from '@pageloom/core';
import fc from 'fast-check';
import { render, runsOf } from './testing';

type Options = Partial<ListStyle> & { direction?: 'rtl'; indent?: object };
const item = (text: string, { direction, indent, ...list }: Options = {}): Block =>
  build.block({
    t: 'paragraph',
    runs: [{ r: 'text', text }],
    paragraph: {
      list: { kind: 'number', level: 0, ...list },
      ...(direction && { direction }),
      ...(indent && { indent }),
    },
  } as never);
const plain = (text: string) => build.paragraph(`¶${text}`);
/** `marker text` for each item in order, and `¶` for a block that is none. */
const shown = async (blocks: Block[], height = 600) => {
  const result = await render(blocks, {}, height);
  const texts = result.pages.flatMap((_, page) => runsOf(result, page).map((run) => run.text));
  const found: string[] = [];
  for (let i = 0; i < texts.length; i++) {
    const text = texts[i] as string;
    if (text.startsWith('¶')) found.push('¶');
    else found.push(`${text} ${texts[++i]}`);
  }
  return found;
};
const xs = async (blocks: Block[]) => {
  const result = await render(blocks);
  return runsOf(result).map((run) => Math.round(run.x[0] as number));
};

describe('lists', () => {
  test('numbers items, and nested levels count on their own in their own style', async () => {
    expect(
      await shown([
        item('a'),
        item('b'),
        item('c', { level: 1 }),
        item('d', { level: 1 }),
        item('e', { level: 2 }),
        item('f'),
        item('g', { level: 1 }),
      ]),
    ).toEqual(['1. a', '2. b', 'a. c', 'b. d', 'i. e', '3. f', 'a. g']);
  });

  test('a block that is not an item ends the list; start continues one and restart begins again', async () => {
    expect(
      await shown([
        item('a'),
        item('b'),
        plain('x'),
        item('c'),
        item('d', { restart: true }),
        item('e', { restart: true, start: 7 }),
        plain('y'),
        item('f', { start: 4 }),
        item('g'),
      ]),
    ).toEqual(['1. a', '2. b', '¶', '1. c', '1. d', '7. e', '¶', '4. f', '5. g']);
  });

  test('sets bullets by level, and takes its own bullet, check or number format', async () => {
    const bullet = (text: string, level: number, extra: Options = {}) =>
      item(text, { kind: 'bullet', level, ...extra });
    expect(
      await shown([
        bullet('a', 0),
        bullet('b', 1),
        bullet('c', 2),
        bullet('d', 3),
        bullet('e', 0, { format: '·' }),
        item('f', { kind: 'check' }),
      ]),
    ).toEqual(['• a', '– b', '‣ c', '• d', '· e', '[ ] f']);
    expect(
      await shown([
        item('a', { format: '(%1:A)' }),
        item('b', { level: 1, format: '%1.%2' }),
        item('c', { level: 1, format: '%1.%2' }),
        item('d', { level: 2, format: '%1.%2:a.%3:i' }),
      ]),
    ).toEqual(['(A) a', '1.1 b', '1.2 c', '1.b.i d']);
  });

  test('shows 1 for a level above that was never counted', async () => {
    expect(await shown([item('a', { level: 1, format: '%1.%2' })])).toEqual(['1.1 a']);
  });

  test('indents by level: the marker at the level, the text 24 points on', async () => {
    expect(await xs([item('a'), item('b', { level: 1 })])).toEqual([10, 34, 34, 58]);
  });

  test('refuses a level that does not exist, a format of a deeper level, and its own indent', async () => {
    expect(() => render([item('a', { level: 6 })])).toThrow('at most 5');
    await expect(render([item('a', { format: '%2' })])).rejects.toThrow('format');
    await expect(render([item('a', { indent: { hanging: 4 } })])).rejects.toThrow('indent');
  });

  test('goes on over a page break and across a container', async () => {
    const many = Array.from({ length: 30 }, (_, i) => item(`i${i}`));
    const pages = await shown(many, 100);
    expect(pages).toEqual(many.map((_, i) => `${i + 1}. i${i}`));
    const result = await render(many, {}, 100);
    expect(result.pages.length).toBeGreaterThan(1);
    const inside = build.block({
      t: 'stack',
      id: 'box',
      children: [item('b'), item('c')],
    } as never);
    expect(await shown([item('a'), inside, item('d')])).toEqual(['1. a', '2. b', '3. c', '4. d']);
  });

  test('does not number a list in a header, which stays refused', async () => {
    const settings = { header: { default: [item('a')] } } as never;
    await expect(render([plain('x')], {}, 600, settings)).rejects.toThrow('paragraph.list');
  });

  test('refuses right-to-left items, which the text engine cannot tab', async () => {
    await expect(render([item('مرحبا', { direction: 'rtl' })])).rejects.toThrow('Right-to-left');
  });

  test('a list block shows its items, nested lists a level down, and one item for each of the data', async () => {
    const para = (text: string): Block => build.paragraph(text);
    const nested = build.block({
      t: 'list',
      ordered: false,
      items: [[para('x')], [para('y')]],
    } as never);
    const block = build.block({
      t: 'list',
      ordered: true,
      items: [[para('one'), nested], [para('two')]],
    } as never);
    expect(await shown([block])).toEqual(['1. one', '– x', '– y', '2. two']);
    const run = (path: string): Run => ({ r: 'field', path });
    const bound = build.block({
      t: 'list',
      ordered: true,
      binding: 'rows',
      items: [[build.paragraph([run('name')])]],
    } as never);
    const result = await render([bound], { rows: [{ name: 'p' }, { name: 'q' }, { name: 'r' }] });
    expect(runsOf(result).map((found) => found.text)).toEqual(['1.', 'p', '2.', 'q', '3.', 'r']);
    const bad = build.block({
      t: 'list',
      ordered: true,
      items: [[build.block({ t: 'horizontalRule' } as never)]],
    } as never);
    await expect(render([bad])).rejects.toThrow('starts with a paragraph');
  });

  test('counts as a plain count does, whatever the levels', async () => {
    const letters = ['1', 'a', 'i'] as const;
    const marker = (value: number, level: number) => {
      const style = letters[level % 3];
      if (style === '1') return String(value);
      if (style === 'a') return String.fromCharCode(96 + value);
      return ['i', 'ii', 'iii', 'iv', 'v', 'vi', 'vii', 'viii', 'ix', 'x'][value - 1] as string;
    };
    await fc.assert(
      fc.asyncProperty(
        fc.array(fc.integer({ min: 0, max: 2 }), { minLength: 1, maxLength: 9 }),
        async (levels) => {
          const stack: number[] = [];
          const expected = levels.map((level, i) => {
            stack.length = Math.min(stack.length, level + 1);
            stack[level] = (stack[level] ?? 0) + 1;
            return `${marker(stack[level] as number, level)}. n${i}`;
          });
          expect(await shown(levels.map((level, i) => item(`n${i}`, { level })))).toEqual(expected);
        },
      ),
      { numRuns: 30 },
    );
  });
});
