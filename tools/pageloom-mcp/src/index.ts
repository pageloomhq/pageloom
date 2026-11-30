// Pageloom dev MCP server (stdio). Development only; never shipped.
// Every tool returns short, structured text: paths instead of file contents, failures instead of full logs.

import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { z } from 'zod';
import { cap, designFile, doneIds, nextItem, parsePlan, section, unavailable } from './lib';

const ROOT = process.env.PAGELOOM_ROOT ?? process.cwd();
const text = (s: string) => ({ content: [{ type: 'text' as const, text: cap(s) }] });
const read = (p: string) => readFileSync(join(ROOT, p), 'utf8');

async function run(cmd: string[], timeoutMs = 600_000) {
  const proc = Bun.spawn(cmd, { cwd: ROOT, stdout: 'pipe', stderr: 'pipe' });
  const timer = setTimeout(() => proc.kill(), timeoutMs);
  const [out, err] = await Promise.all([
    new Response(proc.stdout).text(),
    new Response(proc.stderr).text(),
  ]);
  clearTimeout(timer);
  return { code: await proc.exited, out, err };
}
const tail = (s: string, n = 40) => s.trim().split('\n').slice(-n).join('\n');

// Every commit subject, so that old items are still seen as done.
const done = async () => {
  const r = await run(['git', 'log', '--format=%s']);
  if (r.code !== 0) throw new Error(`git log failed: ${tail(r.err, 5)}`);
  return doneIds(r.out);
};

const server = new McpServer({ name: 'pageloom-dev', version: '0.1.0' });

// 1. Design: one section of one design file, never the whole folder.
server.registerTool(
  'design_section',
  {
    description:
      "Return one section of a Pageloom design file. Use instead of reading docs/design files. Without heading, returns the file's heading list.",
    inputSchema: {
      file: z.string().describe('e.g. pagination, contracts, tables-lists'),
      heading: z.string().optional(),
    },
  },
  async ({ file, heading }) => {
    const files = readdirSync(join(ROOT, 'docs/design'))
      .filter((f) => f.endsWith('.md'))
      .sort();
    const name = designFile(file, files);
    if (!name) return text(`No such design file. Available: ${files.join(', ')}`);
    return text(section(read(`docs/design/${name}`), heading));
  },
);

// 2. Plan and status: where are we, what is next.
server.registerTool(
  'plan_status',
  {
    description:
      'Return docs/STATUS.md plus the next unfinished build-plan item with its check. Use at the start of a session instead of exploring the repo.',
    inputSchema: {},
  },
  async () => {
    const status = existsSync(join(ROOT, 'docs/STATUS.md'))
      ? read('docs/STATUS.md')
      : '(no STATUS.md yet)';
    const log = (await run(['git', 'log', '--oneline', '-15'])).out;
    const next = nextItem(parsePlan(read('docs/design/build-plan.md')), await done());
    return text(
      `${status}\n\nRecent commits:\n${log}\nNext item: ${next ? `${next.id} ${next.what} — check: ${next.check}` : 'none found'}`,
    );
  },
);

// 3. Checks: lint, dependency rules, typecheck, tests; failures only.
server.registerTool(
  'check',
  {
    description:
      'Run lint, check:deps, typecheck and tests (optionally one package). Returns pass/fail per step and only the failing output tail.',
    inputSchema: { pkg: z.string().optional().describe('e.g. @pageloom/engine') },
  },
  async ({ pkg }) => {
    const f = pkg ? ['--filter', pkg] : [];
    const steps: [string, string[]][] = [
      ['lint', ['bun', 'run', 'lint']],
      ['deps', ['bun', 'run', 'check:deps']],
      ['typecheck', ['bun', 'run', 'typecheck', ...f]],
      ['test', ['bun', 'run', 'test', ...f]],
    ];
    const report: string[] = [];
    for (const [name, cmd] of steps) {
      const r = await run(cmd);
      report.push(r.code === 0 ? `✓ ${name}` : `✗ ${name}\n${tail(`${r.out}\n${r.err}`)}`);
      if (r.code !== 0) break;
    }
    return text(report.join('\n'));
  },
);

// 4. Render: template + data → PDF (and optional PNG), returning a summary only.
server.registerTool(
  'render',
  {
    description:
      'Render a template with data to out/. Returns page count, timings per stage, output hash, warnings and file paths; never the PDF itself.',
    inputSchema: { template: z.string(), data: z.string(), png: z.boolean().optional() },
  },
  async ({ template, data, png }) => {
    const waiting = unavailable('render', await done());
    if (waiting) return text(waiting);
    const r = await run([
      'bun',
      'run',
      'generate',
      template,
      data,
      'out/render.pdf',
      '--json',
      ...(png ? ['--png'] : []),
    ]);
    return text(r.code === 0 ? r.out : `Render failed\n${tail(`${r.out}\n${r.err}`)}`);
  },
);

// 5. Golden tests: only failures, with diff image paths.
server.registerTool(
  'golden',
  {
    description:
      'Run golden visual tests. Returns failing case names with pixel-difference counts and diff image paths.',
    inputSchema: { filter: z.string().optional() },
  },
  async ({ filter }) => {
    const waiting = unavailable('golden', await done());
    if (waiting) return text(waiting);
    const r = await run([
      'bun',
      'run',
      'golden',
      '--json',
      ...(filter ? ['--filter', filter] : []),
    ]);
    return text(
      r.code === 0 ? r.out.trim() || '✓ all golden tests pass' : tail(`${r.out}\n${r.err}`, 60),
    );
  },
);

// 6. Pagination trace for a template: why every page broke.
server.registerTool(
  'pagination_trace',
  {
    description:
      'Return the pagination trace (every page-break decision) for a template and data, to debug layout without screenshots.',
    inputSchema: { template: z.string(), data: z.string() },
  },
  async ({ template, data }) => {
    const waiting = unavailable('pagination_trace', await done());
    if (waiting) return text(waiting);
    const r = await run(['bun', 'run', 'generate', template, data, 'out/trace.pdf', '--trace']);
    return text(r.code === 0 ? r.out : `Trace failed\n${tail(`${r.out}\n${r.err}`)}`);
  },
);

// 7. Benchmarks summary against the baseline.
server.registerTool(
  'bench',
  {
    description:
      'Run engine benchmarks and return a compact table versus bench/baseline.json, flagging budget breaches.',
    inputSchema: { case: z.string().optional() },
  },
  async ({ case: c }) => {
    const waiting = unavailable('bench', await done());
    if (waiting) return text(waiting);
    const r = await run(['bun', 'run', 'bench', ...(c ? ['--case', c] : []), '--summary']);
    return text(r.code === 0 ? tail(r.out) : `Benchmarks failed\n${tail(`${r.out}\n${r.err}`)}`);
  },
);

// 8. Error catalog lookup.
server.registerTool(
  'error_code',
  {
    description: 'Look up a Pageloom error code (e.g. data.required) in the error catalog.',
    inputSchema: { code: z.string() },
  },
  async ({ code }) => {
    const p = 'packages/core/src/errors/catalog.ts';
    if (!existsSync(join(ROOT, p))) return text('Error catalog not built yet (item 0.10).');
    const hit = read(p)
      .split('\n')
      .filter((l) => l.includes(code))
      .slice(0, 10)
      .join('\n');
    return text(hit || 'Code not found.');
  },
);

await server.connect(new StdioServerTransport());
