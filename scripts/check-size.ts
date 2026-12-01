// Fails when a minified, gzipped bundle of a package is larger than its budget in size-budgets.json.
// Run after `bun install`. WebAssembly and font files are not counted.
import { join } from 'node:path';
import budgets from './size-budgets.json';

/** Sizes and budgets are bytes, keyed by package folder. */
export function overBudget(
  sizes: Record<string, number>,
  limits: Record<string, number>,
): string[] {
  return Object.entries(sizes).flatMap(([dir, size]) => {
    const limit = limits[dir];
    if (limit === undefined) return [`${dir}: no size budget`];
    return size > limit ? [`${dir}: ${size} bytes, budget ${limit}`] : [];
  });
}

async function bundleSize(entry: string): Promise<number> {
  const result = await Bun.build({
    entrypoints: [entry],
    target: 'browser',
    minify: true,
    // harfbuzzjs imports it only when it runs on Node.
    external: ['module'],
  });
  let size = 0;
  for (const output of result.outputs) size += Bun.gzipSync(await output.arrayBuffer()).length;
  return size;
}

if (import.meta.main) {
  const root = join(import.meta.dir, '..');
  const sizes: Record<string, number> = {};
  // A budgeted folder that no longer builds makes Bun.build throw, so budgets cannot go stale.
  for (const dir of Object.keys(budgets)) {
    sizes[dir] = await bundleSize(join(root, dir, 'src/index.ts'));
    console.log(`check:size: ${dir} ${sizes[dir]} bytes (gzip)`);
  }
  const violations = overBudget(sizes, budgets);
  for (const violation of violations) console.error(violation);
  if (violations.length > 0) process.exit(1);
}
