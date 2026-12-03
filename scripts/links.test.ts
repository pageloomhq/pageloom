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
