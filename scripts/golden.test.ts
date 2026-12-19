import { afterAll, expect, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { approveCase } from '../packages/testing/src/golden';
import { rasterizePdf } from '../packages/testing/src/raster';
import { runGolden } from './golden';
import { CASES } from './golden-cases';

const MIXED = new Set([
  'page-sizes',
  'page-margins',
  'section-when',
  'paragraph-split',
  'keep-with-next',
  'page-breaks',
  'anchors',
  'receipt',
  'html-certificate',
  'html-letter',
  'html-notice',
  'html-plans',
  'html-ticket',
  'print-emoji',
  'print-css-v2',
  'print-footnotes',
  'print-bleed',
  'print-cmyk',
  'footnotes',
  'print-minutes',
  'print-variants',
  'print-toc',
  'print-watermark',
  'print-watermark-image',
  'page-numbers',
  'last-footer',
  'linked-sections',
  'page-layers',
  'running-titles',
  'math-constructs',
  'chem-reactions',
]);
const A4 = { width: 595.28, height: 841.89 };
// Cases whose PDF has another file's pages copied in before the template's (adr/0148): how many.
const COPIED_BEFORE = new Map([['post-processing', 2]]);
const dir = mkdtempSync(join(tmpdir(), 'pageloom-cases-'));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

test('an independent reader opens every case with pages of the size asked for, and ink on them', async () => {
  for (const golden of CASES) {
    const { pdf, pages: lists } = await golden.build();
    const copied = COPIED_BEFORE.get(golden.name) ?? 0;
    const pages = rasterizePdf(pdf).slice(copied);
    expect(pages).toHaveLength(lists.length);
    for (const [index, page] of pages.entries()) {
      // Every case is A4 but those that choose their sizes.
      const asked = MIXED.has(golden.name) ? lists[index]?.pageSize : A4;
      // Bleed and crop marks lie outside the page, on the sheet the reader shows (adr/0129).
      const print = lists[index]?.print;
      const out = print ? 2 * (print.bleed + (print.marks === 'crop' ? 18 : 0)) : 0;
      expect(page.size.width).toBeCloseTo((asked?.width ?? 0) + out, 1);
      expect(page.size.height).toBeCloseTo((asked?.height ?? 0) + out, 1);
      expect(page.data.some((value) => value < 128)).toBe(true);
    }
  }
}, 60_000);

test('two runs rasterize to identical pixels', async () => {
  const where = { root: join(dir, 'root'), output: join(dir, 'out') };
  for (const golden of CASES) {
    approveCase(golden.name, rasterizePdf((await golden.build()).pdf), where.root);
  }
  const results = await runGolden(CASES, where);
  expect(results.map((result) => result.passed)).toEqual(CASES.map(() => true));
  // It builds every case twice, so it takes longer with each case added.
}, 90_000);

test('golden cannot approve', async () => {
  const run = Bun.spawn(
    [process.execPath, join(import.meta.dir, 'golden.ts'), '--approve', 'mixed-script'],
    { stdout: 'ignore', stderr: 'ignore' },
  );
  expect(await run.exited).not.toBe(0);
});

test('a mistyped filter fails instead of passing', async () => {
  const run = Bun.spawn(
    [process.execPath, join(import.meta.dir, 'golden.ts'), '--filter', 'no-such-case'],
    { stdout: 'ignore', stderr: 'ignore' },
  );
  expect(await run.exited).toBe(1);
});
