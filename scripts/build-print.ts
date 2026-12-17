// Builds @pageloom/print for npm into dist/print (adr/0100): the workspace packages bundled as ESM for Node
// and Bun, third-party packages left as pinned dependencies, the Noto fonts and their licences copied in.
// Usage: bun run scripts/build-print.ts [--pack]
import { existsSync } from 'node:fs';
import { cp, mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { dirname, join, relative } from 'node:path';

const root = join(import.meta.dir, '..');
const out = join(root, 'dist/print');
const VERSION = '1.0.0-beta.0';
export const LICENSE = 'AGPL-3.0-only OR LicenseRef-Pageloom-Commercial';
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

/** Every file under `dir`, recursively. */
async function filesOf(dir: string): Promise<string[]> {
  const entries = await readdir(dir, { withFileTypes: true, recursive: true });
  return entries.filter((e) => e.isFile()).map((e) => join(e.parentPath, e.name));
}

/**
 * Declarations of every bundled package under `types/<name>`, with `@pageloom/*` imports turned into
 * relative ones and relative imports given their `.js` file, so Node16 and bundler resolution both read them.
 */
async function declarations(): Promise<void> {
  const types = join(out, 'types');
  await mkdir(join(out, '.tsconfig'), { recursive: true });
  for (const name of WORKSPACE) {
    // Only `src`: some packages also check folders such as `bench`, which are not shipped.
    const config = join(out, '.tsconfig', `${name}.json`);
    const src = join(root, 'packages', name, 'src');
    await Bun.write(
      config,
      JSON.stringify({ extends: join(root, 'packages', name, 'tsconfig.json'), include: [src] }),
    );
    const tsc = Bun.spawnSync(
      [
        'bunx',
        'tsc',
        '-p',
        config,
        '--noEmit',
        'false',
        '--declaration',
        '--emitDeclarationOnly',
        '--outDir',
        join(types, name),
        '--rootDir',
        join(root, 'packages', name, 'src'),
      ],
      { cwd: root, stdout: 'pipe', stderr: 'pipe' },
    );
    // Core's inferred TypeBox schemas cannot be named in declarations (TS4023); tsc still writes the
    // files, and the release check type-checks a consumer against them.
    if (!existsSync(join(types, name, 'index.d.ts'))) {
      throw new Error(`tsc ${name}: ${tsc.stdout}${tsc.stderr}`);
    }
  }
  const target = (from: string, path: string) => {
    if (existsSync(`${path}.d.ts`)) return `${path}.js`;
    if (existsSync(join(path, 'index.d.ts'))) return join(path, 'index.js');
    return undefined;
  };
  const specifier = (from: string, path: string) => {
    const found = relative(dirname(from), path).split('\\').join('/');
    return found.startsWith('.') ? found : `./${found}`;
  };
  for (const file of await filesOf(types)) {
    // Tests and test helpers are not part of the package.
    if (file.endsWith('.test.d.ts') || file.includes('/testing/')) {
      await rm(file);
      continue;
    }
    if (!file.endsWith('.d.ts')) continue;
    const text = await readFile(file, 'utf8');
    const fixed = text.replace(/(from |import\()(['"])([^'"]+)\2/g, (whole, lead, quote, spec) => {
      let path: string | undefined;
      if (spec.startsWith('@pageloom/')) {
        const [pkg, ...rest] = spec.slice('@pageloom/'.length).split('/');
        path = target(file, join(types, pkg, rest.length > 0 ? rest.join('/') : 'index'));
      } else if (spec.startsWith('.') && !spec.endsWith('.js') && !spec.endsWith('.json')) {
        path = target(file, join(dirname(file), spec));
      }
      return path ? `${lead}${quote}${specifier(file, path)}${quote}` : whole;
    });
    if (fixed !== text) await writeFile(file, fixed);
  }
  await rm(join(out, '.tsconfig'), { recursive: true });
  await Bun.write(join(out, 'index.d.ts'), "export * from './types/print/index.js';\n");
  await Bun.write(join(out, 'server.d.ts'), "export * from './types/print/server.js';\n");
}

export async function buildPrint(): Promise<string> {
  await rm(out, { recursive: true, force: true });
  await mkdir(out, { recursive: true });
  const dependencies = await thirdParty();
  const result = await Bun.build({
    entrypoints: ['index.ts', 'server.ts', 'cli.ts', 'worker.ts'].map((file) =>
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

  await declarations();

  const fonts = join(root, 'assets/fonts');
  await mkdir(join(out, 'fonts'));
  for (const file of await readdir(fonts)) {
    if (file.endsWith('.ttf') || file.endsWith('.txt') || file === 'manifest.json') {
      await cp(join(fonts, file), join(out, 'fonts', file));
    }
  }
  await cp(join(root, 'packages/print/README.md'), join(out, 'README.md'));
  await cp(join(root, 'packages/print/MIGRATING.md'), join(out, 'MIGRATING.md'));
  // Dual licence (AGPL-3.0 or commercial); the fonts keep their own licences in fonts/.
  for (const file of ['LICENSE', 'COMMERCIAL-LICENSE.md'])
    await cp(join(root, file), join(out, file));
  await Bun.write(
    join(out, 'package.json'),
    `${JSON.stringify(
      {
        name: '@pageloom/print',
        version: VERSION,
        description: 'HTML to PDF without a browser',
        license: LICENSE,
        type: 'module',
        exports: {
          '.': { types: './index.d.ts', default: './index.js' },
          './server': { types: './server.d.ts', default: './server.js' },
        },
        bin: { 'pageloom-print': 'cli.js' },
        // npm checks provenance against this URL; it must name the repository that builds the package.
        repository: {
          type: 'git',
          url: 'git+https://github.com/pageloomhq/pageloom.git',
          directory: 'packages/print',
        },
        homepage: 'https://github.com/pageloomhq/pageloom/tree/main/packages/print#readme',
        bugs: 'https://github.com/pageloomhq/pageloom/issues',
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
