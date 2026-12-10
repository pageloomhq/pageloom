import { describe, expect, test } from 'bun:test';
import type { DisplayList } from '@pageloom/display-list';
import { textString } from './metadata';
import { MOST_OUTLINE_ITEMS, type PdfOutlineItem } from './outline';
import { concat, readPdf } from './test-pdf';
import { createPdfWriter } from './writer';

const page = (...ids: string[]): DisplayList => ({
  pageSize: { width: 100, height: 100 },
  commands: ids.map((blockId, i) => ({ op: 'anchor' as const, blockId, x: 5, y: 10 * (i + 1) })),
  resources: { fonts: [], images: [] },
});
const item = (title: string, level: number, destination = 'a'): PdfOutlineItem => ({
  title,
  level,
  destination,
});

async function write(outline: PdfOutlineItem[], ...pages: DisplayList[]) {
  const chunks: Uint8Array[] = [];
  const writer = createPdfWriter((chunk) => void chunks.push(chunk), {
    fonts: [],
    subsetter: new Uint8Array(),
    outline,
  });
  for (const list of pages) await writer.addPage(list);
  await writer.finish();
  return [...readPdf(concat(chunks)).objects.values()];
}
const find = (objects: { dict: string }[], text: string) =>
  objects.filter((o) => o.dict.includes(text)).map((o) => o.dict);

describe('the outline of a PDF', () => {
  test('is nested by level, with a title and a place for each item', async () => {
    const objects = await write(
      [item('One', 1, 'a'), item('One.1', 2, 'b'), item('One.2', 2, 'c'), item('Two', 1, 'd')],
      page('a', 'b'),
      page('c', 'd'),
    );
    const root = find(objects, '/Type /Outlines')[0] ?? '';
    expect(root).toMatch(/\/First \d+ 0 R \/Last \d+ 0 R \/Count 4/);
    const items = find(objects, '/Dest [');
    expect(items).toHaveLength(4);
    expect(items[0]).toContain(`/Title ${textString('One')}`);
    // The first has two under it, and a next; the last has a previous and none under it.
    expect(items[0]).toMatch(/\/Next \d+ 0 R \/First \d+ 0 R \/Last \d+ 0 R \/Count 2/);
    expect(items[1]).toContain('/Parent');
    expect(items[3]).toMatch(/\/Prev \d+ 0 R \/Dest/);
    expect(items[3]).not.toContain('/First');
    expect(items[0]).toMatch(/\/Dest \[\d+ 0 R \/XYZ 5 90 null\]/);
    const catalog = find(objects, '/Type /Catalog')[0] ?? '';
    expect(catalog).toMatch(/\/Outlines \d+ 0 R \/PageMode \/UseOutlines/);
  });

  test('puts an item whose level skips one under the nearest above, and a lower one beside', async () => {
    const objects = await write(
      [item('A', 1, 'a'), item('B', 3, 'b'), item('C', 2, 'c'), item('D', 1, 'd')],
      page('a', 'b', 'c', 'd'),
    );
    const items = find(objects, '/Dest [');
    expect(items[0]).toContain('/Count 2');
    // B is under A, and C beside B under A: both are A's.
    expect(items[1]).toContain('/Parent');
    expect(items[2]).toMatch(/\/Prev/);
  });

  test('has no outline when it has no items, and refuses bad items and missing places', async () => {
    const none = await write([], page('a'));
    expect(find(none, '/Outlines')).toHaveLength(0);
    await expect(write([item('x', 0)], page('a'))).rejects.toThrow('level');
    await expect(write([item(' ', 1)], page('a'))).rejects.toThrow('title');
    await expect(write([item('x', 1, 'nowhere')], page('a'))).rejects.toThrow('destination');
    await expect(
      write(
        Array.from({ length: MOST_OUTLINE_ITEMS + 1 }, (_, i) => item(`t${i}`, 1)),
        page('a'),
      ),
    ).rejects.toThrow('too many');
  });
});
