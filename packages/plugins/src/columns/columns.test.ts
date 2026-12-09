import { describe, expect, test } from 'bun:test';
import { type Block, build } from '@pageloom/core';
import fc from 'fast-check';
import { render, runsOf } from '../testing';

const para = (text: string, options: Parameters<typeof build.paragraph>[1] = {}) =>
  build.paragraph(text, options);
const columns = (children: Block[], options: Record<string, unknown> = {}): Block =>
  build.block({ t: 'columns', id: 'c', count: 2, gap: 20, children, ...options } as never);
const words = (count: number, prefix = 'w') =>
  Array.from({ length: count }, (_, i) => para(`${prefix}${i}`));

/** The column of each run, from where it starts: 10 is the first of two, 120 the second. */
const placed = async (blocks: Block[], height = 600) => {
  const result = await render(blocks, {}, height);
  return result.pages.map((_, page) =>
    runsOf(result, page).map((run) => ({ text: run.text, x: Math.round(run.x[0] as number) })),
  );
};

describe('columns', () => {
  test('balances a short flow across the columns, in reading order', async () => {
    const [page] = await placed([columns(words(6))]);
    expect(page?.filter((run) => run.x === 10).map((run) => run.text)).toEqual(['w0', 'w1', 'w2']);
    expect(page?.filter((run) => run.x === 120).map((run) => run.text)).toEqual(['w3', 'w4', 'w5']);
  });

  test('fills the first column to the page, then the second, then the next page', async () => {
    const pages = await placed([columns(words(40))], 100);
    expect(pages.length).toBeGreaterThan(2);
    const order = pages.flatMap((page) => [
      ...page.filter((run) => run.x === 10),
      ...page.filter((run) => run.x === 120),
    ]);
    expect(order.map((run) => run.text)).toEqual(words(40).map((_, i) => `w${i}`));
    // The first page fills both columns.
    expect(pages[0]?.some((run) => run.x === 120)).toBe(true);
  });

  test('divides a paragraph between lines, between columns', async () => {
    const long = para(Array.from({ length: 60 }, (_, i) => `word${i}`).join(' '));
    const [page] = await placed([columns([long])], 600);
    const left = page?.filter((run) => run.x === 10) ?? [];
    const right = page?.filter((run) => run.x === 120) ?? [];
    expect(left.length).toBeGreaterThan(0);
    expect(right.length).toBeGreaterThan(0);
    expect([...left, ...right].map((run) => run.text).join(' ')).toContain('word59');
  });

  test('a column break ends the column, and the sidebar takes its own width', async () => {
    const block = columns([para('Side'), para('Main', { breakBefore: 'column' })], {
      widths: [1, 3],
    });
    const [page] = await placed([block]);
    const side = page?.find((run) => run.text === 'Side');
    const main = page?.find((run) => run.text === 'Main');
    expect(side?.x).toBe(10);
    // One part in four of the 180 points the gap leaves, and the gap.
    expect(main?.x).toBe(10 + 45 + 20);
  });

  test('moves a block whole between columns of different widths, and keeps one with the next', async () => {
    const heading = para('Head', { keepWithNext: true });
    const pages = await placed([columns([...words(5), heading, para('After')])], 70);
    const all = pages.flatMap((page) => page);
    const head = all.find((run) => run.text === 'Head');
    const after = all.find((run) => run.text === 'After');
    expect(head).toBeDefined();
    expect(after).toBeDefined();
    // They stand in the same column of the same page.
    const pageOf = (text: string) =>
      pages.findIndex((page) => page.some((run) => run.text === text));
    expect(pageOf('Head')).toBe(pageOf('After'));
    expect(head?.x).toBe(after?.x as number);
  });

  test('refuses more column breaks than columns, widths that do not match, and a block too tall', async () => {
    const breaks = [
      para('a'),
      para('b', { breakBefore: 'column' }),
      para('c', { breakBefore: 'column' }),
    ];
    await expect(render([columns(breaks)])).rejects.toThrow('column breaks');
    await expect(render([columns(words(2), { widths: [1] })])).rejects.toThrow('widths');
    const long = para(Array.from({ length: 80 }, (_, i) => `word${i}`).join(' '), {
      keepTogether: true,
    });
    await expect(render([columns([long])], {}, 100)).rejects.toThrow('taller than a page');
  });

  test('a column break outside columns, and other page rules inside them, are refused', async () => {
    await expect(render([para('a', { breakBefore: 'column' })])).rejects.toThrow('breakBefore');
    await expect(render([columns([para('a', { breakBefore: 'page' })])])).rejects.toThrow(
      'breakBefore',
    );
  });

  test('loses no block and shows none twice, whatever the sizes', async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.integer({ min: 1, max: 40 }),
        fc.integer({ min: 1, max: 4 }),
        fc.integer({ min: 60, max: 200 }),
        async (count, columnCount, height) => {
          const block = columns(words(count), { count: columnCount, gap: 8 });
          const pages = await placed([block], height);
          const seen = pages.flatMap((page) => page.map((run) => run.text));
          expect(seen.sort()).toEqual(
            words(count)
              .map((_, i) => `w${i}`)
              .sort(),
          );
        },
      ),
      { numRuns: 25 },
    );
  });
});
