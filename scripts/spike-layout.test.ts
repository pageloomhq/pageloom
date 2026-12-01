import { afterAll, expect, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const dir = mkdtempSync(join(tmpdir(), 'pageloom-layout-'));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

async function generate(name: string): Promise<Uint8Array> {
  const out = join(dir, name);
  const run = Bun.spawn([process.execPath, join(import.meta.dir, 'spike-layout.ts'), out], {
    stdout: 'ignore',
    stderr: 'inherit',
  });
  expect(await run.exited).toBe(0);
  return Bun.file(out).bytes();
}

test('two processes write identical bytes', async () => {
  const first = await generate('a.pdf');
  expect(first.length).toBeGreaterThan(1000);
  expect(await generate('b.pdf')).toEqual(first);
});
