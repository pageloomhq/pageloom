import { describe, expect, test } from 'bun:test';
import { type Block, type BuiltInBlock, build } from '@pageloom/core';
import fc from 'fast-check';
import { render, runsOf } from '../testing';

type Options = Partial<Extract<BuiltInBlock, { t: 'table' }>>;
const COLUMNS = [
  build.column('Item', { path: 'name' }),
  build.column('Qty', { path: 'qty', width: 60, align: 'end', format: 'integer' }),
];
const table = (options: Options = {}): Block =>
  build.block({ t: 'table', id: 't', binding: 'items', columns: COLUMNS, ...options });
const items = (qty: (i: number) => number | string, count: number) => ({
  items: Array.from({ length: count }, (_, i) => ({ name: `Item ${i}`, qty: qty(i) })),
});
const texts = async (...args: Parameters<typeof render>) => {
  const result = await render(...args);
  return result.pages.map((_, page) => runsOf(result, page).map((run) => run.text));
};
/** The numbers of the items a page shows. */
const shownItems = (page: string[]) =>
  page.filter((text) => text.startsWith('Item ')).map((text) => Number(text.slice(5)));

describe('rows a break adds', () => {
  test('carries the total of the rows above every break, and brings it to the next page', async () => {
    const pages = await texts(
      [table({ carryForward: 'qty' })],
      items((i) => i * 1000, 40),
      160,
    );
    expect(pages.length).toBeGreaterThan(2);
    let total = 0;
    for (const [at, page] of pages.entries()) {
      if (at > 0)
        expect(page.slice(0, 4)).toEqual([
          'Item',
          'Qty',
          'Brought forward',
          total.toLocaleString('en-US'),
        ]);
      for (const i of shownItems(page)) total += i * 1000;
      if (at < pages.length - 1) {
        expect(page.slice(-2)).toEqual(['Carried forward', total.toLocaleString('en-US')]);
      }
    }
  });

  test('takes its own labels, and adds notes where it carries no total', async () => {
    const continuationRows = {
      top: [build.text('Continued from the last page')],
      bottom: [build.text('Continued on the next page')],
    };
    const pages = await texts(
      [table({ continuationRows })],
      items((i) => i, 30),
      160,
    );
    expect(pages.length).toBeGreaterThan(1);
    expect(pages[0]?.join(' ')).toEndWith('Continued on the next page');
    expect(pages[1]?.join(' ')).toStartWith('Item Qty Continued from the last page');
    expect(pages.at(-1)?.join(' ')).not.toContain('Continued on');
    const labelled = await texts(
      [table({ carryForward: 'qty', continuationRows })],
      items((i) => i, 30),
      160,
    );
    expect(labelled[0]?.join(' ')).toMatch(/Continued on the next page \S+$/);
  });

  test('closes every page with the footer row when asked', async () => {
    const columns = [
      build.column('Item', { path: 'name', footer: [build.text('Signed')] }),
      COLUMNS[1] as (typeof COLUMNS)[number],
    ];
    const pages = await texts(
      [table({ columns, footer: 'everyPage' })],
      items((i) => i, 30),
      160,
    );
    expect(pages.length).toBeGreaterThan(1);
    for (const page of pages) expect(page.at(-1)).toBe('Signed');
    const once = await texts(
      [table({ columns })],
      items((i) => i, 30),
      160,
    );
    expect(once.flat().filter((text) => text === 'Signed')).toHaveLength(1);
  });

  test('counts a divided row in its last part', async () => {
    const long = Array.from({ length: 150 }, (_, i) => `w${i}`).join(' ');
    const data = {
      items: [
        { name: 'Item 0', qty: 1 },
        { name: long, qty: 500 },
        { name: 'Item 2', qty: 1 },
      ],
    };
    const pages = await texts([table({ carryForward: 'qty' })], data, 160);
    expect(pages.length).toBeGreaterThan(2);
    // Every break inside the long row carries only the row above it.
    for (const page of pages.slice(0, -2)) expect(page.at(-1)).toBe('1');
    expect(pages.at(-1)).toContain('Item 2');
  });

  test('refuses what a static table cannot add', async () => {
    const cell = { blocks: [build.paragraph('a')] };
    const cases: [Options, string][] = [
      [{ carryForward: 'x' }, 'carryForward'],
      [{ continuationRows: { top: [build.text('x')] } }, 'continuationRows'],
      [{ footer: 'everyPage' }, 'no footer row'],
    ];
    for (const [options, reason] of cases) {
      const block = build.block({ t: 'table', id: 's', columns: [{}], rows: [[cell]], ...options });
      await expect(render([block])).rejects.toThrow(reason);
    }
  });
});

test('a carried total is the exact sum of the rows above its break', async () => {
  await fc.assert(
    fc.asyncProperty(
      fc.array(fc.integer({ min: -10_000, max: 10_000 }), { minLength: 1, maxLength: 60 }),
      fc.integer({ min: 120, max: 400 }),
      async (cents, height) => {
        // Hundredths, which binary fractions do not hold exactly.
        const columns = [
          COLUMNS[0] as (typeof COLUMNS)[number],
          build.column('Amount', {
            path: 'qty',
            width: 80,
            format: { type: 'number', decimals: 2 },
          }),
        ];
        const data = items((i) => (cents[i] as number) / 100, cents.length);
        const pages = await texts([table({ columns, carryForward: 'qty' })], data, height);
        let total = 0n;
        for (const page of pages.slice(0, -1)) {
          for (const i of shownItems(page)) total += BigInt(cents[i] as number);
          const negative = total < 0n;
          const whole = (negative ? -total : total) / 100n;
          const part = ((negative ? -total : total) % 100n).toString().padStart(2, '0');
          const text = `${negative ? '-' : ''}${whole.toLocaleString('en-US')}.${part}`;
          expect(page.at(-1)).toBe(text);
        }
      },
    ),
    { numRuns: 30 },
  );
});
