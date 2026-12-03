// The links of the golden case, read back from its PDF: snapshots cannot show them.
import { expect, test } from 'bun:test';
import { pageLinks } from '../packages/testing/src/index';
import { CASES } from './golden-cases';

test('a reader finds the links of the PDF where their text is', async () => {
  const golden = CASES.find((candidate) => candidate.name === 'links');
  const { pdf, pages } = await (golden as NonNullable<typeof golden>).build();
  const written = pages.flatMap((page) =>
    page.commands.flatMap((command) => (command.op === 'link' ? [command] : [])),
  );
  const found = pageLinks(pdf);
  expect(written.length).toBeGreaterThan(5);
  expect(found.map((link) => link.uri)).toEqual(
    written.map(({ target }) => ('url' in target ? target.url : '')),
  );
  for (const [i, { rect }] of found.entries()) {
    const { x, y, width, height } = (written[i] as (typeof written)[number]).rect;
    const expected = [x, y, x + width, y + height];
    for (const [side, value] of rect.entries())
      expect(value).toBeCloseTo(expected[side] as number, 2);
  }
});

test('a reader follows links to blocks to the pages that show them', async () => {
  const golden = CASES.find((candidate) => candidate.name === 'link-blocks');
  const { pdf, pages } = await (golden as NonNullable<typeof golden>).build();
  const anchors = new Map(
    pages.flatMap((page, index) =>
      page.commands.flatMap((c) => (c.op === 'anchor' ? [[c.blockId, index] as const] : [])),
    ),
  );
  const written = pages.flatMap((page) =>
    page.commands.flatMap((c) => (c.op === 'link' && 'blockId' in c.target ? [c.target] : [])),
  );
  expect(pages.length).toBeGreaterThan(1);
  expect(anchors.size).toBe(4);
  expect(pageLinks(pdf).map((link) => link.to)).toEqual(
    written.map(({ blockId }) => anchors.get(blockId)),
  );
});
