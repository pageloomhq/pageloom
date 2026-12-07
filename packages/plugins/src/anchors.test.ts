import { describe, expect, test } from 'bun:test';
import { type Block, build } from '@pageloom/core';
import { layoutDocument } from '@pageloom/engine';
import { builtinPlugins } from './registry';
import { render, resources } from './testing';

const para = (id: string, extra: object = {}) =>
  ({ ...build.paragraph(`text of ${id}`, { id }), ...extra }) as Block;
const find = (result: Awaited<ReturnType<typeof render>>, page: number, id: string) =>
  result.pages[page]?.content.find((found) => found.box.id === id)?.box;

describe('anchors', () => {
  test('a block anchored to the foot of the page stands on its last line', async () => {
    const result = await render(
      [para('a'), para('s', { anchor: 'bottomOfPage' }), para('b')],
      {},
      300,
    );
    const s = find(result, 0, 's');
    // The page is 320 tall with 10 of margin: the content area ends at 310.
    expect((s?.y ?? 0) + (s?.height ?? 0)).toBeCloseTo(310, 3);
    expect(find(result, 0, 'b')?.y).toBeLessThan(s?.y ?? 0);
  });

  test('totals anchored to the last page stand at its foot, after all the rest', async () => {
    const result = await render(
      [para('total', { anchor: 'bottomOfLastPage' }), para('a'), para('b')],
      {},
      300,
    );
    expect(result.pages).toHaveLength(1);
    const total = find(result, 0, 'total');
    expect((total?.y ?? 0) + (total?.height ?? 0)).toBeCloseTo(310, 3);
    expect(result.pages[0]?.content.map((found) => found.box.id)).toEqual(['a', 'b', 'total']);
  });
});

describe('rolls', () => {
  const roll = (body: Block[], page: object = { size: 'Receipt80' }) =>
    layoutDocument(
      build.template(
        [
          build.section(body, {
            page: { margins: { top: 10, right: 8, bottom: 12, left: 8 }, ...page },
            footer: { default: [para('foot')] },
          } as never),
        ],
        { fonts: [{ id: 'body', family: 'Noto Sans', source: 'builtin' }] },
      ),
      {},
      { plugins: builtinPlugins, resources },
    );

  test('a receipt is as wide as its paper and as long as what is on it, footer included', async () => {
    const short = await roll([para('a')]);
    const long = await roll([para('a'), para('b'), para('c'), para('d')]);
    expect(short.pages).toHaveLength(1);
    expect(short.displayLists[0]?.pageSize.width).toBeCloseTo(226.77, 2);
    const [shortHeight, longHeight] = [short, long].map(
      (one) => one.displayLists[0]?.pageSize.height ?? 0,
    );
    expect(longHeight).toBeGreaterThan(shortHeight as number);
    expect(shortHeight).toBeLessThan(200);
    // The footer ends at the footer distance (36) from the foot, and the page is no taller.
    const foot = short.pages[0]?.footer;
    expect((foot?.y ?? 0) + (foot?.height ?? 0) + 36).toBeCloseTo(shortHeight as number, 3);
  });

  test('a long roll continues on another page at the most a PDF holds', async () => {
    const many = Array.from({ length: 1500 }, (_, i) => para(`p${i}`));
    const result = await roll(many, { size: 'Receipt58' });
    expect(result.pages.length).toBeGreaterThan(1);
    for (const list of result.displayLists) expect(list.pageSize.height).toBeLessThanOrEqual(14400);
  }, 60_000);
});
