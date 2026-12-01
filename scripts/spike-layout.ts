// Item 0.8 spike: writes the layout page in Bun and prints its SHA-256.
// bun run scripts/spike-layout.ts [out.pdf]
import { dirname, join, resolve } from 'node:path';
import { buildLayoutPdf } from './spike-layout-doc';
import { readResources } from './spike-scripts';
import { sha256Hex } from './spike-scripts-doc';

const root = join(import.meta.dir, '..');

// taffy-layout is installed for the engine only, and does not export the WebAssembly file.
export const taffyPath = () =>
  join(
    dirname(Bun.resolveSync('taffy-layout/wasm', join(root, 'packages/engine'))),
    'taffy_wasm_bg.wasm',
  );

export async function buildLayoutInBun(): Promise<Uint8Array> {
  return buildLayoutPdf({ ...(await readResources()), taffy: await Bun.file(taffyPath()).bytes() });
}

if (import.meta.main) {
  const out = resolve(process.argv[2] ?? join(root, 'out/layout.pdf'));
  const pdf = await buildLayoutInBun();
  await Bun.write(out, pdf);
  console.log(`wrote ${out}\nsha256 ${await sha256Hex(pdf)}`);
}
