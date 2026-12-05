// The images beside a template, for scripts: each file of its `assets` folder, named by its asset ID.
import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import type { MemoryImage } from '../packages/engine/src/index';

const KINDS = ['.png', '.jpg', '.jpeg'];

export async function readAssets(folder: string): Promise<MemoryImage[]> {
  const assets = join(folder, 'assets');
  if (!existsSync(assets)) return [];
  const names = readdirSync(assets)
    .filter((name) => KINDS.some((kind) => name.endsWith(kind)))
    .sort();
  return Promise.all(
    names.map(async (name) => ({
      id: name.slice(0, name.lastIndexOf('.')),
      data: await Bun.file(join(assets, name)).bytes(),
    })),
  );
}
