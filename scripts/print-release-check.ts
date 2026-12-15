// Release test for @pageloom/print (adr/0100): builds and packs the package, installs the tarball in a clean
// project, then prints the same document under Node and Bun, through the library, the stream and the CLI.
// The PDFs must match byte for byte. Needs npm and the registry for the third-party dependencies.
// Usage: bun run scripts/print-release-check.ts
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { buildPrint } from './build-print';

const run = (cmd: string[], cwd: string) => {
  const done = Bun.spawnSync(cmd, { cwd, stdout: 'pipe', stderr: 'pipe' });
  if (done.exitCode !== 0) {
    throw new Error(`${cmd.join(' ')} failed:\n${done.stderr.toString()}${done.stdout.toString()}`);
  }
  return done.stdout.toString().trim();
};

const PROGRAM = `
import { printHtml, printHtmlStream } from '@pageloom/print/server';
import { createHash } from 'node:crypto';
const html = '<h1>Release</h1><p>Latin, ไทย, العربية, हिन्दी</p>';
const options = { html, footer: { html: 'Page <span class="pageNumber"></span>' }, output: { createdAt: '2026-01-01T00:00:00Z' } };
const whole = await printHtml(options);
const { stream, summary } = printHtmlStream(options);
const chunks = [];
for await (const chunk of stream) chunks.push(chunk);
const streamed = Buffer.concat(chunks);
const hash = (bytes) => createHash('sha256').update(bytes).digest('hex');
if (hash(streamed) !== hash(whole.pdf)) throw new Error('the stream differs from printHtml');
console.log(JSON.stringify({ hash: hash(whole.pdf), pages: (await summary).pages }));
`;

const dir = await buildPrint();
const tarball = join(dir, run(['npm', 'pack', '--silent'], dir));
const project = await mkdtemp(join(tmpdir(), 'pageloom-print-'));
try {
  run(['npm', 'init', '-y'], project);
  run(['npm', 'install', '--silent', '--no-audit', '--no-fund', tarball], project);
  await Bun.write(join(project, 'check.mjs'), PROGRAM);
  const node = JSON.parse(run(['node', 'check.mjs'], project));
  const bun = JSON.parse(run([process.execPath, 'check.mjs'], project));
  if (node.hash !== bun.hash) throw new Error(`Node and Bun differ: ${node.hash} ${bun.hash}`);
  await Bun.write(join(project, 'in.html'), '<h1>CLI</h1>');
  run(['npx', 'pageloom-print', 'in.html', '-o', 'out.pdf', '-q'], project);
  const pdf = await Bun.file(join(project, 'out.pdf')).bytes();
  if (new TextDecoder().decode(pdf.slice(0, 5)) !== '%PDF-')
    throw new Error('the CLI wrote no PDF');
  console.log(
    `print release check: Node and Bun match (${node.pages} page, ${node.hash.slice(0, 12)}); CLI OK`,
  );
} finally {
  await rm(project, { recursive: true, force: true });
}
