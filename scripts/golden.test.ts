import { afterAll, expect, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { approveCase } from '../packages/testing/src/golden';
import { rasterizePdf } from '../packages/testing/src/raster';
import { runGolden } from './golden';
import { CASES } from './golden-cases';

const dir = mkdtempSync(join(tmpdir(), 'pageloom-cases-'));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

test('an independent reader opens every case as A4 pages with ink on them', async () => {
  for (const golden of CASES) {
    const { pdf, pages: lists } = await golden.build();
    const pages = rasterizePdf(pdf);
    expect(pages).toHaveLength(lists.length);
    for (const page of pages) {
      expect(page.size.width).toBeCloseTo(595.28, 2);
      expect(page.size.height).toBeCloseTo(841.89, 2);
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
