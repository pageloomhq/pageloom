// Builds @pageloom/print for npm into dist/print (adr/0100): the workspace packages bundled as ESM for Node
// and Bun, third-party packages left as pinned dependencies, the Noto fonts and their licences copied in.
// Usage: bun run scripts/build-print.ts [--pack]
import { cp, mkdir, readdir, rm } from 'node:fs/promises';
import { join } from 'node:path';

const root = join(import.meta.dir, '..');
const out = join(root, 'dist/print');
const VERSION = '0.1.0-beta.0';
const WORKSPACE = [
  'core',
  'display-list',
  'pdf',
  'engine',
  'html',
  'plugins',
  'print',
  'print-fonts-noto',
];

/** Pinned third-party dependencies of the bundled workspace packages. */
async function thirdParty(): Promise<Record<string, string>> {
  const found: Record<string, string> = {};
  for (const name of WORKSPACE) {
    const manifest = await Bun.file(join(root, 'packages', name, 'package.json')).json();
    for (const [dep, version] of Object.entries<string>(manifest.dependencies ?? {})) {
      if (dep.startsWith('@pageloom/')) continue;
      if (found[dep] !== undefined && found[dep] !== version) {
        throw new Error(`${dep} is pinned to ${found[dep]} and ${version}`);
      }
      found[dep] = version;
    }
  }
  return Object.fromEntries(Object.entries(found).sort(([a], [b]) => a.localeCompare(b)));
}

export async function buildPrint(): Promise<string> {
  await rm(out, { recursive: true, force: true });
  await mkdir(out, { recursive: true });
  const dependencies = await thirdParty();
  const result = await Bun.build({
    entrypoints: ['index.ts', 'server.ts', 'cli.ts'].map((file) =>
      join(root, 'packages/print/src', file),
    ),
    outdir: out,
    target: 'node',
    format: 'esm',
    splitting: true,
    external: Object.keys(dependencies),
  });
  if (!result.success) {
    for (const log of result.logs) console.error(log);
    throw new Error('build failed');
  }
  // The CLI runs under Node: Bun keeps the source's `bun` shebang, so replace it.
  const cli = join(out, 'cli.js');
  const code = await Bun.file(cli).text();
  await Bun.write(cli, `#!/usr/bin/env node\n${code.replace(/^#!.*\n/, '')}`);

  const fonts = join(root, 'assets/fonts');
  await mkdir(join(out, 'fonts'));
  for (const file of await readdir(fonts)) {
    if (file.endsWith('.ttf') || file.endsWith('.txt') || file === 'manifest.json') {
      await cp(join(fonts, file), join(out, 'fonts', file));
    }
  }
  await cp(join(root, 'packages/print/README.md'), join(out, 'README.md'));
  await Bun.write(
    join(out, 'package.json'),
    `${JSON.stringify(
      {
        name: '@pageloom/print',
        version: VERSION,
        description: 'HTML to PDF without a browser',
        type: 'module',
        exports: { '.': './index.js', './server': './server.js' },
        bin: { 'pageloom-print': './cli.js' },
        engines: { node: '>=22' },
        dependencies,
      },
      null,
      2,
    )}\n`,
  );
  return out;
}

if (import.meta.main) {
  const dir = await buildPrint();
  console.log(`built ${dir}`);
  if (Bun.argv.includes('--pack')) {
    const packed = Bun.spawnSync(['npm', 'pack', '--silent'], { cwd: dir });
    console.log(`packed ${join(dir, packed.stdout.toString().trim())}`);
  }
}
