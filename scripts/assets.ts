// The images beside a template, for scripts: each file of its `assets` folder, named by its asset ID.
import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import type { MemoryImage } from '../packages/engine/src/index';

const KINDS = ['.png', '.jpg', '.jpeg'];

export async function readAssets(folder: string): Promise<MemoryImage[]> {
  const assets = join(folder, 'assets');
  if (!existsSync(assets)) return [];
  const files = readdirSync(assets, { withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => entry.name)
    .filter((name) => KINDS.some((kind) => name.toLowerCase().endsWith(kind)))
    .sort();
  const named = new Map<string, string>();
  for (const name of files) {
    const id = name.slice(0, name.lastIndexOf('.'));
    // A file named only by its extension names no asset.
    if (id === '') continue;
    const other = named.get(id);
    if (other) throw new Error(`two files of ${assets} name the asset ${id}: ${other}, ${name}`);
    named.set(id, name);
  }
  return Promise.all(
    [...named].map(async ([id, name]) => ({
      id,
      data: await Bun.file(join(assets, name)).bytes(),
    })),
  );
}
