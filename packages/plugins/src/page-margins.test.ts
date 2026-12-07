import { expect, test } from 'bun:test';
import { build } from '@pageloom/core';
import { layoutDocument } from '@pageloom/engine';
import { builtinPlugins } from './registry';
import { resources, runsOf } from './testing';

const break_ = (id: string) => ({ ...build.paragraph(id, { id }), breakBefore: 'page' }) as never;

async function lefts(page: object, count: number) {
  const body = Array.from({ length: count }, (_, i) =>
    i === 0 ? build.paragraph('p0', { id: 'p0' }) : break_(`p${i}`),
  );
  const template = build.template([build.section(body, { page } as never)], {
    fonts: [{ id: 'body', family: 'Noto Sans', source: 'builtin' }],
  });
  const laid = await layoutDocument(template, {}, { plugins: builtinPlugins, resources });
  return laid.displayLists.map((_, i) => Math.min(...runsOf(laid, i).flatMap((r) => [...r.x])));
}

const side = (n: number) => ({ top: n, right: n, bottom: n, left: n });

test('text starts at the left margin of its own page', async () => {
  const base = { size: { width: 300, height: 300 }, margins: side(50) };
  const [plain] = await lefts(base, 1);
  const [one, two, three] = await lefts(
    { ...base, mirrored: true, gutter: { size: 20, edge: 'left' } },
    3,
  );
  // The gutter is at the inner edge: the left on odd pages, the right on even pages.
  expect((one as number) - (plain as number)).toBeCloseTo(20, 1);
  expect(two).toBeCloseTo(plain as number, 1);
  expect(three).toBeCloseTo(one as number, 5);
  const [first, later] = await lefts({ ...base, firstPageMargins: { left: 80, right: 20 } }, 2);
  expect((first as number) - (plain as number)).toBeCloseTo(30, 1);
  expect(later).toBeCloseTo(plain as number, 5);
});
