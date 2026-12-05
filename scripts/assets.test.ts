import { afterAll, expect, test } from 'bun:test';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { readAssets } from './assets';

const root = mkdtempSync(join(tmpdir(), 'pageloom-assets-'));
afterAll(() => rmSync(root, { recursive: true, force: true }));

function folder(name: string, files: string[]): string {
  const assets = join(root, name, 'assets');
  mkdirSync(join(assets, 'dir.png'), { recursive: true });
  for (const file of files) writeFileSync(join(assets, file), file);
  return join(root, name);
}

test('takes the picture files beside a template, named without their extension', async () => {
  const found = await readAssets(folder('good', ['LOGO.PNG', 'a.b.jpg', '.png', 'notes.txt']));
  expect(found.map((image) => image.id)).toEqual(['LOGO', 'a.b']);
  expect(await readAssets(join(root, 'nothing'))).toEqual([]);
});

test('says which two files claim one ID', async () => {
  await expect(readAssets(folder('twice', ['logo.png', 'logo.jpg']))).rejects.toThrow(
    'logo.jpg, logo.png',
  );
});
