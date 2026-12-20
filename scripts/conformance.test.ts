import { expect, test } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { type ConformanceResult, conformanceCases, runCase } from './conformance';

const recorded: ConformanceResult[] = await Bun.file(
  join(import.meta.dir, '../docs/conformance/results.json'),
).json();

test('every case is in the recorded results, in order', async () => {
  const cases = await conformanceCases();
  expect(cases.map(({ category, name }) => `${category} / ${name}`)).toEqual(
    recorded.map(({ category, name }) => `${category} / ${name}`),
  );
});

test('a case prints as recorded, the same bytes twice', async () => {
  const scratch = await mkdtemp(join(tmpdir(), 'conformance-test-'));
  try {
    const cases = await conformanceCases();
    const item = cases.find((c) => c.name === 'puppeteer-receipt.html #2');
    if (!item) throw new Error('no such case');
    const {
      pdfA: _,
      pdfUA: _u,
      ...result
    } = await runCase({ ...item, noPdfA: 'not checked here' }, scratch);
    const {
      pdfA: __,
      pdfUA: __u,
      ...expected
    } = recorded.find((r) => r.name === item.name) as ConformanceResult;
    expect(result).toEqual(expected);
  } finally {
    await rm(scratch, { recursive: true, force: true });
  }
});
