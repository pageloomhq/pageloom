import { afterAll, expect, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { serve } from './serve-spike';
import { FONT_FILES } from './spike-scripts-doc';

const dir = mkdtempSync(join(tmpdir(), 'pageloom-scripts-'));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

async function generate(name: string): Promise<Uint8Array> {
  const out = join(dir, name);
  const run = Bun.spawn([process.execPath, join(import.meta.dir, 'spike-scripts.ts'), out], {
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

test('the browser page and everything it loads are served', async () => {
  const server = await serve(0);
  try {
    const paths = [
      '/',
      '/app.js',
      '/expected',
      '/harfbuzz.wasm',
      '/harfbuzz-subset.wasm',
      '/taffy.wasm',
    ];
    for (const path of [...paths, ...FONT_FILES.map((file) => `/fonts/${file}`)]) {
      const response = await fetch(new URL(path, server.url));
      expect([path, response.status]).toEqual([path, 200]);
      expect((await response.arrayBuffer()).byteLength).toBeGreaterThan(0);
    }
    expect((await fetch(new URL('/package.json', server.url))).status).toBe(404);
  } finally {
    await server.stop(true);
  }
});
