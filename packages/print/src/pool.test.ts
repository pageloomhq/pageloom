import { expect, test } from 'bun:test';
import { PrintError } from './errors';
import { createPrintPool, errorOf, needsCaller, printMany } from './pool';
import { printHtml } from './server';

test('printMany prints on workers, in order, with the same bytes as printHtml', async () => {
  const jobs = ['One', 'Two', 'Three'].map((word) => ({ html: `<p>${word} สวัสดี</p>` }));
  const results = await printMany(jobs, { concurrency: 2 });
  const alone = await Promise.all(jobs.map((job) => printHtml(job)));
  expect(results.map((r) => r.ok && r.result.hash)).toEqual(alone.map((r) => r.hash));
  const first = results[0];
  expect(first?.ok && first.result.pdf).toEqual(alone[0]?.pdf);
}, 60_000);

test('a failed job keeps its PrintError and does not stop the others', async () => {
  const results = await printMany([{ html: '<p>ok</p>' }, { html: 1 as unknown as string }], {
    concurrency: 2,
  });
  expect(results[0]?.ok).toBe(true);
  const failed = results[1];
  if (failed?.ok !== false) throw new Error('expected a failure');
  expect(failed.error).toBeInstanceOf(PrintError);
  expect((failed.error as PrintError).code).toBe('print.invalid_options');
}, 60_000);

test('jobs holding functions print on the calling thread', async () => {
  const job = {
    html: '<p>{{shout name}}</p>',
    data: { name: 'ada' },
    helpers: { shout: (v: unknown) => String(v).toUpperCase() },
  };
  expect(needsCaller(job)).toBe(true);
  expect(needsCaller({ html: '<p/>', images: { resources: { a: new Uint8Array(4) } } })).toBe(
    false,
  );
  const [result] = await printMany([job], { concurrency: 1 });
  expect(result?.ok && result.result.hash).toBe((await printHtml(job)).hash);
}, 60_000);

test('concurrency and a closed pool are checked', async () => {
  expect(printMany([], { concurrency: 0 })).rejects.toThrow('concurrency');
  expect(await printMany([])).toEqual([]);
  const pool = createPrintPool({ size: 1 });
  await pool.close();
  expect(pool.print({ html: '<p/>' })).rejects.toThrow('closed');
});

test('worker errors are rebuilt with their code and path', () => {
  const error = errorOf({
    name: 'PrintError',
    message: 'page.size: unknown',
    code: 'print.invalid_options',
    path: 'page.size',
  });
  expect(error).toBeInstanceOf(PrintError);
  expect(error.message).toBe('page.size: unknown');
  expect((error as PrintError).path).toBe('page.size');
});
