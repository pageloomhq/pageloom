// Fails when a package breaks the dependency rules in docs/design/contracts.md (section 1)
// and docs/design/architecture.md ("Dependency rules").
import { readFileSync } from 'node:fs';
import { builtinModules } from 'node:module';
import { dirname, join, posix } from 'node:path';
import ts from 'typescript';

export interface PackageInput {
  /** Repo-relative folder, for example `packages/core`. */
  dir: string;
  manifest: { name: string } & Partial<Record<DependencyField, Record<string, string>>>;
  /** Source files, with paths relative to `dir`. */
  files: { path: string; source: string }[];
}

const FIELDS = [
  'dependencies',
  'devDependencies',
  'peerDependencies',
  'optionalDependencies',
] as const;
type DependencyField = (typeof FIELDS)[number];

const SCOPE = '@pageloom/';
// Internal dependencies allowed per package. Packages not listed are limited only by the db rule.
const ALLOWED: Record<string, string[]> = {
  core: [],
  'display-list': [],
  pdf: ['display-list'],
  engine: ['core', 'display-list', 'pdf'],
  plugins: ['core', 'display-list', 'engine'],
  html: ['core', 'engine'],
  print: ['core', 'display-list', 'pdf', 'engine', 'html', 'plugins', 'print-fonts-noto'],
  'print-fonts-noto': [],
  'print-images': [],
  'print-preview': ['display-list', 'engine', 'pdf', 'print'],
  playground: ['print', 'print-fonts-noto', 'print-preview'],
  designer: ['core', 'engine', 'plugins', 'display-list', 'ui'],
  docx: ['core', 'engine', 'plugins'],
  net: [],
  ui: [],
  web: [
    'core',
    'display-list',
    'engine',
    // The HTML converter for rich paste, loaded on first use (adr/0154).
    'html',
    'plugins',
    'print-fonts-noto',
    'ui',
    'designer',
    'sdk',
    'app-kit',
  ],
};
const DB_USERS = new Set(['api', 'worker', 'db']);
// mupdf is AGPL and used for tests only, so nothing that ships may reach it.
const TEST_ONLY = /^mupdf(\/|$)/;
// The same package installed under another name.
const TEST_ONLY_ALIAS = /^npm:mupdf(@|$)/;
// print's server-only files (adr/0098, adr/0110): they may use node:* and load the Noto add-on.
const PRINT_SERVER = new Set([
  'src/cli.ts',
  'src/server.ts',
  'src/default-printer.ts',
  'src/pool.ts',
  'src/worker.ts',
  'src/http.ts',
]);

const PORTABLE = new Set([
  'core',
  'docx',
  'display-list',
  'pdf',
  'engine',
  'html',
  'plugins',
  'print',
  'print-fonts-noto',
  'print-images',
  'print-preview',
]);

const TEST_FILE = /\.test\.tsx?$/;
const PANEL_FILE = /(^|\/)panel\.tsx$/;
const REACT = /^react(-dom)?(\/|$)/;

function isRuntimeModule(spec: string): boolean {
  if (spec === 'bun' || spec.startsWith('bun:') || spec.startsWith('node:')) return true;
  return builtinModules.includes(spec.split('/')[0] ?? spec);
}

export function checkPackage({ dir, manifest, files }: PackageInput): string[] {
  const self = manifest.name.slice(SCOPE.length);
  const violations: string[] = [];

  const checkInternal = (target: string, devOnly: boolean, where: string) => {
    if (target === self) return;
    if (target === 'db' && !DB_USERS.has(self)) {
      violations.push(`${where}: only api and worker may depend on ${SCOPE}db`);
      return;
    }
    const allowed = ALLOWED[self];
    if (target === 'testing') {
      if (!devOnly) violations.push(`${where}: ${SCOPE}testing is for tests only`);
      return;
    }
    if (!allowed || allowed.includes(target)) return;
    violations.push(`${where}: ${manifest.name} must not depend on ${SCOPE}${target}`);
  };

  for (const field of FIELDS) {
    for (const [dep, version] of Object.entries(manifest[field] ?? {})) {
      const where = `${dir}/package.json (${field})`;
      if (self !== 'testing' && (TEST_ONLY.test(dep) || TEST_ONLY_ALIAS.test(version))) {
        violations.push(`${where}: only ${SCOPE}testing may depend on ${dep}`);
      }
      if (dep.startsWith(SCOPE)) {
        checkInternal(dep.slice(SCOPE.length), field === 'devDependencies', where);
      } else if (PORTABLE.has(self) && self !== 'plugins' && REACT.test(dep)) {
        // plugins may declare React for its panels; its imports are checked per file.
        violations.push(`${where}: portable package must not depend on ${dep}`);
      }
    }
  }

  for (const { path, source } of files) {
    const where = `${dir}/${path}`;
    const isTest = TEST_FILE.test(path);
    for (const { fileName: spec } of ts.preProcessFile(source, true, true).importedFiles) {
      if (spec.startsWith('.')) {
        if (posix.join(posix.dirname(path), spec).startsWith('..')) {
          violations.push(`${where}: relative import "${spec}" leaves the package`);
        }
      } else if (spec.startsWith(SCOPE)) {
        const target = spec.slice(SCOPE.length).split('/')[0] ?? '';
        checkInternal(target, isTest, where);
        // The add-on stays optional: only print's server and CLI entries load it.
        const entry = PRINT_SERVER.has(path);
        if (self === 'print' && target === 'print-fonts-noto' && !entry && !isTest) {
          violations.push(`${where}: only print's server files may import "${spec}"`);
        }
      } else if (self !== 'testing' && TEST_ONLY.test(spec)) {
        violations.push(`${where}: only ${SCOPE}testing may import "${spec}"`);
      } else if (PORTABLE.has(self) && !isTest) {
        const panel = self === 'plugins' && PANEL_FILE.test(path);
        const cli =
          (self === 'print' && PRINT_SERVER.has(path)) ||
          (self === 'print-fonts-noto' && path === 'src/server.ts') ||
          (self === 'print-images' && path === 'src/server.ts');
        if ((isRuntimeModule(spec) && !cli) || (REACT.test(spec) && !panel)) {
          violations.push(`${where}: portable package must not import "${spec}"`);
        }
      }
    }
  }

  return violations;
}

/** The root manifest is not a package, but its dependencies are installed for everything. */
export function checkRoot(manifest: Partial<PackageInput['manifest']>): string[] {
  return FIELDS.flatMap((field) =>
    Object.entries(manifest[field] ?? {})
      .filter(([dep, version]) => TEST_ONLY.test(dep) || TEST_ONLY_ALIAS.test(version))
      .map(([dep]) => `package.json (${field}): only ${SCOPE}testing may depend on ${dep}`),
  );
}

function readPackages(root: string): PackageInput[] {
  const manifests = [...new Bun.Glob('{apps,packages,tools}/*/package.json').scanSync(root)].sort();
  return manifests.map((file) => {
    const dir = dirname(file);
    const sources = new Bun.Glob('**/*.{ts,tsx,mts,cts,js,jsx,mjs,cjs}');
    return {
      dir,
      manifest: JSON.parse(readFileSync(join(root, file), 'utf8')),
      files: [...sources.scanSync(join(root, dir))]
        .filter((path) => !/(^|\/)(node_modules|dist)\//.test(path))
        .sort()
        .map((path) => ({ path, source: readFileSync(join(root, dir, path), 'utf8') })),
    };
  });
}

if (import.meta.main) {
  const root = join(import.meta.dir, '..');
  const packages = readPackages(root);
  const violations = [
    ...checkRoot(JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'))),
    ...packages.flatMap(checkPackage),
  ];
  for (const violation of violations) console.error(violation);
  if (violations.length > 0) process.exit(1);
  console.log(`check:deps: ${packages.length} packages OK`);
}
