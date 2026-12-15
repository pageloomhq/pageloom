import { describe, expect, test } from 'bun:test';
import { checkPackage, checkRoot, type PackageInput } from './check-deps';

function check(dir: string, extra: Partial<PackageInput> = {}) {
  const name = `@pageloom/${dir.split('/')[1]}`;
  return checkPackage({ dir, manifest: { name }, files: [], ...extra });
}
const dependsOn = (name: string, ...deps: string[]) => ({
  name,
  dependencies: Object.fromEntries(deps.map((d) => [d, 'workspace:*'])),
});
const source = (text: string, path = 'src/index.ts') => ({ files: [{ path, source: text }] });

describe('dependency direction', () => {
  test('accepts the directions in the contracts', () => {
    const manifest = dependsOn(
      '@pageloom/engine',
      '@pageloom/core',
      '@pageloom/display-list',
      '@pageloom/pdf',
    );
    expect(check('packages/engine', { manifest })).toEqual([]);
  });

  test.each([
    ['core', '@pageloom/display-list'],
    ['display-list', '@pageloom/core'],
    ['pdf', '@pageloom/engine'],
    ['engine', '@pageloom/plugins'],
    ['html', '@pageloom/plugins'],
  ])('%s must not depend on %s', (pkg, dep) => {
    const manifest = dependsOn(`@pageloom/${pkg}`, dep);
    expect(check(`packages/${pkg}`, { manifest })).toHaveLength(1);
  });

  test('checks every dependency field', () => {
    for (const field of ['devDependencies', 'peerDependencies', 'optionalDependencies']) {
      const manifest = { name: '@pageloom/pdf', [field]: { '@pageloom/engine': 'workspace:*' } };
      expect(check('packages/pdf', { manifest })).toHaveLength(1);
    }
  });

  test('allows testing as a development dependency only', () => {
    const dev = { name: '@pageloom/core', devDependencies: { '@pageloom/testing': 'workspace:*' } };
    const prod = dependsOn('@pageloom/core', '@pageloom/testing');
    expect(check('packages/core', { manifest: dev })).toEqual([]);
    expect(check('packages/core', { manifest: prod })).toHaveLength(1);
    const code = "import '@pageloom/testing';";
    expect(check('packages/core', source(code, 'src/a.test.ts'))).toEqual([]);
    expect(check('packages/core', source(code))).toHaveLength(1);
  });

  test('checks imports, including type-only, re-export, dynamic and subpath', () => {
    for (const code of [
      "import type { A } from '@pageloom/engine';",
      "export * from '@pageloom/engine';",
      "await import('@pageloom/engine/layout');",
    ]) {
      expect(check('packages/pdf', source(code))).toHaveLength(1);
    }
  });

  test('rejects relative imports that leave the package', () => {
    const code = "import '../../engine/src/index';";
    expect(check('packages/pdf', source(code))).toHaveLength(1);
    expect(check('packages/pdf', source("import './writer';"))).toEqual([]);
    expect(check('packages/pdf', source("import '../a';", 'src/deep/b.ts'))).toEqual([]);
  });
});

// The table in docs/design/contracts.md, section 1, with every other pair forbidden.
describe('package boundaries', () => {
  const packages = ['core', 'display-list', 'pdf', 'engine', 'plugins', 'html', 'designer'];
  const targets = [...packages, 'ui', 'db'];
  const allowed: Record<string, string[]> = {
    core: [],
    'display-list': [],
    pdf: ['display-list'],
    engine: ['core', 'display-list', 'pdf'],
    plugins: ['core', 'display-list', 'engine'],
    html: ['core', 'engine'],
    designer: ['core', 'engine', 'plugins', 'display-list', 'ui'],
  };

  test.each(packages)('%s depends only on what the table allows', (pkg) => {
    for (const target of targets.filter((name) => name !== pkg)) {
      const manifest = dependsOn(`@pageloom/${pkg}`, `@pageloom/${target}`);
      const violations = check(`packages/${pkg}`, { manifest });
      expect([target, violations.length]).toEqual([target, allowed[pkg]?.includes(target) ? 0 : 1]);
    }
  });

  test.each(packages.filter((name) => name !== 'designer'))('%s may not import React', (pkg) => {
    expect(check(`packages/${pkg}`, source("import 'react';"))).toHaveLength(1);
  });
});

describe('test-only dependencies', () => {
  test.each(['packages/engine', 'packages/pdf', 'apps/api'])('%s may not use mupdf', (dir) => {
    const name = `@pageloom/${dir.split('/')[1]}`;
    for (const field of ['dependencies', 'devDependencies']) {
      const manifest = { name, [field]: { mupdf: '1.28.6' } };
      expect(check(dir, { manifest })).toHaveLength(1);
    }
    for (const path of ['src/index.ts', 'src/a.test.ts']) {
      expect(check(dir, source("import 'mupdf';", path))).toHaveLength(1);
    }
  });

  test('testing may use mupdf', () => {
    const manifest = { name: '@pageloom/testing', dependencies: { mupdf: '1.28.6' } };
    expect(check('packages/testing', { manifest, ...source("import 'mupdf';") })).toEqual([]);
  });

  test('an alias or the root manifest does not get past the rule', () => {
    const aliased = { name: '@pageloom/api', dependencies: { reader: 'npm:mupdf@1.28.6' } };
    expect(check('apps/api', { manifest: aliased })).toHaveLength(1);
    expect(checkRoot({ devDependencies: { mupdf: '1.28.6' } })).toHaveLength(1);
    expect(checkRoot({ dependencies: { reader: 'npm:mupdf@1.28.6' } })).toHaveLength(1);
    expect(checkRoot({ devDependencies: { turbo: '2.11.11' } })).toEqual([]);
  });

  test('apps may not ship testing', () => {
    const manifest = dependsOn('@pageloom/api', '@pageloom/testing');
    expect(check('apps/api', { manifest })).toHaveLength(1);
  });
});

describe('db', () => {
  test.each(['apps/api', 'apps/worker'])('%s may use db', (dir) => {
    const manifest = dependsOn(`@pageloom/${dir.split('/')[1]}`, '@pageloom/db');
    expect(check(dir, { manifest })).toEqual([]);
  });

  test.each(['apps/docs', 'packages/sdk', 'packages/engine'])('%s may not', (dir) => {
    const manifest = dependsOn(`@pageloom/${dir.split('/')[1]}`, '@pageloom/db');
    expect(check(dir, { manifest })).toHaveLength(1);
    expect(check(dir, source("import '@pageloom/db';"))).toHaveLength(1);
  });
});

describe('portable packages', () => {
  const portable = ['core', 'display-list', 'pdf', 'engine', 'html', 'plugins'];

  test.each(portable)('%s rejects Node and Bun modules', (pkg) => {
    for (const spec of ['node:fs', 'fs', 'fs/promises', 'bun', 'bun:sqlite']) {
      expect(check(`packages/${pkg}`, source(`import '${spec}';`))).toHaveLength(1);
    }
  });

  test.each(portable)('%s rejects React imports', (pkg) => {
    for (const spec of ['react', 'react/jsx-runtime', 'react-dom']) {
      expect(check(`packages/${pkg}`, source(`import '${spec}';`))).toHaveLength(1);
    }
  });

  test('rejects React in a manifest', () => {
    const manifest = dependsOn('@pageloom/engine', 'react');
    expect(check('packages/engine', { manifest })).toHaveLength(1);
  });

  test('lets plugin panels, and only panels, use React', () => {
    const manifest = dependsOn('@pageloom/plugins', 'react');
    const panel = source("import 'react';", 'src/table/panel.tsx');
    expect(check('packages/plugins', { manifest, ...panel })).toEqual([]);
    expect(check('packages/plugins', source("import 'node:fs';", 'src/panel.tsx'))).toHaveLength(1);
  });

  test('lets only the print CLI use Node and Bun modules', () => {
    const file = (path: string) => source("import 'node:fs';", path);
    expect(check('packages/print', file('src/cli.ts'))).toEqual([]);
    expect(check('packages/print', file('src/index.ts'))).toHaveLength(1);
    expect(check('packages/print', source("import 'react';", 'src/cli.ts'))).toHaveLength(1);
    expect(check('packages/print', file('src/server.ts'))).toEqual([]);
    expect(check('packages/print-fonts-noto', file('src/server.ts'))).toEqual([]);
    expect(check('packages/print-fonts-noto', file('src/index.ts'))).toHaveLength(1);
  });

  test('keeps the Noto add-on out of the portable print library', () => {
    const noto = (path: string) => source("import '@pageloom/print-fonts-noto/server';", path);
    expect(check('packages/print', noto('src/server.ts'))).toEqual([]);
    expect(check('packages/print', noto('src/printer.ts'))).toHaveLength(1);
  });

  test('lets test files use bun:test', () => {
    const file = source("import { test } from 'bun:test';", 'src/a.test.ts');
    expect(check('packages/core', file)).toEqual([]);
  });

  test('does not restrict other packages', () => {
    expect(check('apps/api', source("import 'node:fs';"))).toEqual([]);
  });
});
