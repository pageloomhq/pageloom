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

test('an independent reader opens every case as one A4 page with ink on it', async () => {
  for (const golden of CASES) {
    const pages = rasterizePdf((await golden.build()).pdf);
    expect(pages).toHaveLength(1);
    expect(pages[0]?.size.width).toBeCloseTo(595.28, 2);
    expect(pages[0]?.size.height).toBeCloseTo(841.89, 2);
    expect(pages[0]?.data.some((value) => value < 128)).toBe(true);
  }
});

test('two runs rasterize to identical pixels', async () => {
  const where = { root: join(dir, 'root'), output: join(dir, 'out') };
  for (const golden of CASES) {
    approveCase(golden.name, rasterizePdf((await golden.build()).pdf), where.root);
  }
  const results = await runGolden(CASES, where);
  expect(results.map((result) => result.passed)).toEqual(CASES.map(() => true));
}, 30_000);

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
