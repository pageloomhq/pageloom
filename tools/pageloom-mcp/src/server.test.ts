import { afterAll, beforeAll, expect, test } from 'bun:test';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';

const root = mkdtempSync(join(tmpdir(), 'pageloom-mcp-'));
const client = new Client({ name: 'test', version: '0.0.0' });

// Without this, GIT_DIR (set inside git hooks) would point the fixture commits at the real repository.
const env = Object.fromEntries(
  Object.entries(process.env as Record<string, string>).filter(([key]) => !key.startsWith('GIT_')),
);

function git(...args: string[]) {
  const identity = ['-c', 'user.name=test', '-c', 'user.email=test@example.invalid'];
  const result = Bun.spawnSync(
    ['git', ...identity, '-c', 'commit.gpgsign=false', '-c', 'core.hooksPath=/dev/null', ...args],
    {
      cwd: root,
      env,
    },
  );
  if (result.exitCode !== 0) throw new Error(result.stderr.toString());
}

async function call(name: string, args: Record<string, unknown> = {}): Promise<string> {
  const result = await client.callTool({ name, arguments: args });
  return (result.content as { text: string }[])[0]?.text ?? '';
}

beforeAll(async () => {
  mkdirSync(join(root, 'docs/design'), { recursive: true });
  writeFileSync(join(root, 'docs/STATUS.md'), '# Status\nfixture\n');
  writeFileSync(join(root, 'docs/design/model.md'), '# Model\n## Blocks\ntext\n');
  writeFileSync(
    join(root, 'docs/design/build-plan.md'),
    '| 0.1 | Monorepo | CI green |\n| 0.12 | Tooling | Connects |\n',
  );
  git('init', '-q');
  git('commit', '-q', '--allow-empty', '-m', 'build: scaffold (0.1)');
  for (let i = 0; i < 20; i++) git('commit', '-q', '--allow-empty', '-m', `chore: ${i}`);
  await client.connect(
    new StdioClientTransport({
      command: process.execPath,
      args: [join(import.meta.dir, 'index.ts')],
      env: { ...env, PAGELOOM_ROOT: root },
    }),
  );
}, 30_000);

afterAll(async () => {
  await client.close();
  rmSync(root, { recursive: true, force: true });
});

test('lists the tools', async () => {
  const { tools } = await client.listTools();
  expect(tools.map((tool) => tool.name).sort()).toEqual([
    'bench',
    'check',
    'design_section',
    'error_code',
    'golden',
    'pagination_trace',
    'plan_status',
    'render',
  ]);
});

test('design_section returns headings, a section, or the file list', async () => {
  expect(await call('design_section', { file: 'model' })).toBe('# Model\n## Blocks');
  expect(await call('design_section', { file: 'model', heading: 'blocks' })).toContain('text');
  expect(await call('design_section', { file: '../STATUS' })).toStartWith('No such design file');
});

test('plan_status finds finished items beyond the recent commits', async () => {
  const out = await call('plan_status');
  expect(out).toContain('fixture');
  expect(out).toContain('Next item: 0.12 Tooling');
});

test('tools for later items say so', async () => {
  const input = { template: 't.json', data: 'd.json' };
  expect(await call('render', input)).toBe('render is available after item 0.6.');
  expect(await call('pagination_trace', input)).toContain('after item 2.2');
  expect(await call('golden')).toContain('after item 0.9');
  expect(await call('bench')).toContain('after item 1.13');
});
