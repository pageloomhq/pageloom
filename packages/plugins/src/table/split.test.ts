import { describe, expect, test } from 'bun:test';
import { type Block, type BuiltInBlock, build, type TableCell } from '@pageloom/core';
import fc from 'fast-check';
import { render, runsOf } from '../testing';

type Options = Partial<Extract<BuiltInBlock, { t: 'table' }>>;
const words = (prefix: string, count: number) =>
  Array.from({ length: count }, (_, i) => `${prefix}${i}`).join(' ');
const bound = (options: Options = {}): Block =>
  build.block({
    t: 'table',
    id: 't',
    binding: 'items',
    columns: [build.column('A', { path: 'a' }), build.column('B', { path: 'b' })],
    ...options,
  });
const pageTexts = async (...args: Parameters<typeof render>) => {
  const result = await render(...args);
  const pages = result.pages.map((_, page) =>
    runsOf(result, page).flatMap((run) => run.text.split(/\s+/).filter(Boolean)),
  );
  return { result, pages };
};
/** The words of a prefix, in the order the pages show them. */
const shown = (pages: string[][], prefix: string) =>
  pages.flat().filter((word) => new RegExp(`^${prefix}\\d+$`).test(word));

describe('rows that divide', () => {
  test('divides a row taller than a page between its lines, and says so', async () => {
    const items = [{ a: words('a', 150), b: words('b', 40) }];
    const { result, pages } = await pageTexts([bound()], { items }, 200);
    expect(pages.length).toBeGreaterThan(2);
    expect(shown(pages, 'a')).toEqual(words('a', 150).split(' '));
    expect(shown(pages, 'b')).toEqual(words('b', 40).split(' '));
    // The header repeats over every part.
    for (const page of pages) expect(page.slice(0, 2)).toEqual(['A', 'B']);
    const notes = result.report.adjustments.filter((found) => found.kind === 'row-split');
    expect(notes).toEqual(
      pages.slice(1).map((_, page) => ({ kind: 'row-split', blockId: 't', page })),
    );
  });

  test('moves a row that a page holds to the next page whole', async () => {
    const before = build.paragraph(words('p', 60), { id: 'p' });
    const items = [{ a: words('a', 40), b: 'x' }];
    const { result, pages } = await pageTexts([before, bound()], { items }, 200);
    expect(pages).toHaveLength(2);
    expect(shown([pages[0] ?? []], 'a')).toEqual([]);
    expect(result.report.adjustments).toEqual([]);
  });

  test('starts a divided row on the page where it falls, unless rows may not divide', async () => {
    const before = build.paragraph('Before', { id: 'p' });
    const items = [{ a: words('a', 150), b: 'x' }];
    const on = await pageTexts([before, bound()], { items }, 200);
    expect(shown([on.pages[0] ?? []], 'a').length).toBeGreaterThan(0);
    const off = await pageTexts([before, bound({ allowRowSplit: false })], { items }, 200);
    // The header goes with it: it never stands alone at the foot of a page.
    expect(off.pages[0]).toEqual(['Before']);
    expect(shown(off.pages, 'a')).toEqual(words('a', 150).split(' '));
  });

  test('divides the blocks of a static cell, and a table in a cell repeats its header', async () => {
    const inner = build.block({
      t: 'table',
      id: 'inner',
      binding: 'rows',
      columns: [build.column('Inner', { path: 'n' })],
      minRowsTop: 1,
      minRowsBottom: 1,
    });
    const cell = (blocks: Block[]): TableCell => ({ blocks });
    const outer = build.block({
      t: 'table',
      id: 'outer',
      columns: [{}, {}],
      headerRows: 0,
      rows: [[cell([build.paragraph(words('a', 120))]), cell([inner])]],
    });
    const rows = Array.from({ length: 30 }, (_, i) => ({ n: `n${i}` }));
    const { pages } = await pageTexts([outer], { rows }, 200);
    expect(pages.length).toBeGreaterThan(1);
    expect(shown(pages, 'a')).toEqual(words('a', 120).split(' '));
    expect(shown(pages, 'n')).toEqual(rows.map((row) => row.n));
    for (const page of pages) expect(page).toContain('Inner');
  });

  test('refuses rows joined by a merge that no page holds', async () => {
    const tall: TableCell = { blocks: [build.paragraph(words('a', 200))], rowspan: 2 };
    const outer = build.block({
      t: 'table',
      id: 'outer',
      columns: [{}, {}],
      headerRows: 0,
      rows: [
        [tall, { blocks: [build.paragraph('b')] }],
        [null, { blocks: [build.paragraph('c')] }],
      ],
    });
    await expect(render([outer], {}, 200)).rejects.toThrow('render.block_too_tall');
  });
});

test('a divided row loses and repeats no word of any cell', async () => {
  await fc.assert(
    fc.asyncProperty(
      fc.array(fc.tuple(fc.integer({ min: 1, max: 160 }), fc.integer({ min: 1, max: 160 })), {
        minLength: 1,
        maxLength: 4,
      }),
      fc.integer({ min: 120, max: 400 }),
      async (sizes, height) => {
        const items = sizes.map(([a, b], i) => ({ a: words(`a${i}x`, a), b: words(`b${i}x`, b) }));
        const { pages } = await pageTexts([bound()], { items }, height);
        for (const [i, [a, b]] of sizes.entries()) {
          expect(shown(pages, `a${i}x`)).toEqual(words(`a${i}x`, a).split(' '));
          expect(shown(pages, `b${i}x`)).toEqual(words(`b${i}x`, b).split(' '));
        }
      },
    ),
    { numRuns: 25 },
  );
});
