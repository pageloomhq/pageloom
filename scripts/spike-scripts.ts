// Item 0.7 spike: writes the mixed-script page in Bun and prints its SHA-256.
// bun run scripts/spike-scripts.ts [out.pdf]
import { join, resolve } from 'node:path';
import { buildScriptsPdf, FONT_FILES, type SpikeResources, sha256Hex } from './spike-scripts-doc';

const root = join(import.meta.dir, '..');

export const fontPath = (file: string) => join(root, 'assets/fonts', file);
export const wasmPath = (file: string) =>
  Bun.resolveSync(`harfbuzzjs/dist/${file}`, import.meta.dir);

export async function readResources(): Promise<SpikeResources> {
  return {
    fonts: await Promise.all(FONT_FILES.map((file) => Bun.file(fontPath(file)).bytes())),
    subsetter: await Bun.file(wasmPath('harfbuzz-subset.wasm')).bytes(),
  };
}

export async function buildInBun(): Promise<Uint8Array> {
  return buildScriptsPdf(await readResources());
}

if (import.meta.main) {
  const out = resolve(process.argv[2] ?? join(root, 'out/scripts.pdf'));
  const pdf = await buildInBun();
  await Bun.write(out, pdf);
  console.log(`wrote ${out}\nsha256 ${await sha256Hex(pdf)}`);
}
