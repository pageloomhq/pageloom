// `pageloom`: the API from a terminal. Not part of the browser-safe entry point (src/index.ts).
import { watch } from 'node:fs';
import { readFile, writeFile } from 'node:fs/promises';
import { basename, extname } from 'node:path';
import { parseArgs } from 'node:util';
import { type HtmlDocument, Pageloom } from './client';
import { PageloomConnectionError, PageloomError } from './errors';
import type { Environment, Pin, Problem } from './types';

export const HELP = `Usage: pageloom <command> [arguments] [flags]

Documents:
  generate <templateId> --data <file>     One PDF from a published template (--env or --version)
  validate <templateId> --data <file>     Free dry run; --layout also counts pages; exit 1 when invalid
  render <document> [--data <file>]       HTML (.html, or .json with html, css, page, ...) to PDF
  preview <document> [--data <file>]      Like render, then again whenever a file changes
  jobs create <templateId> --records <file> [--output zip|merged] [--name-field <f>] [--wait]
  jobs get <jobId> [--wait]               A job; with --out, downloads its file once finished

Workspace:
  templates list | templates get <id>
  templates export <id> --out <file> [--version <n>]   The template and its files as a bundle
  import <file> --format pdfme|html|pdf-form|bundle [--name <name>]
  assets upload <file> [--name <name>] | assets list
  credits

Flags:
  --out <file>        where a PDF or zip is written (default: the name the server gives)
  --env <name>        staging or production       --version <n>   a version number
  --css <file>        stylesheet for an .html document
  --key, --workspace, --base-url   default PAGELOOM_API_KEY, PAGELOOM_WORKSPACE_ID, PAGELOOM_BASE_URL
  -h, --help

A test key (sk_test_...) renders free, with every page marked TEST.`;

export interface Io {
  env: Record<string, string | undefined>;
  out: (text: string) => void;
  err: (text: string) => void;
  fetch?: typeof fetch;
  /** Stops `preview`; for tests. */
  signal?: AbortSignal;
}

const OPTIONS = {
  data: { type: 'string' },
  records: { type: 'string' },
  out: { type: 'string', short: 'o' },
  env: { type: 'string' },
  version: { type: 'string' },
  css: { type: 'string' },
  layout: { type: 'boolean' },
  format: { type: 'string' },
  name: { type: 'string' },
  output: { type: 'string' },
  'name-field': { type: 'string' },
  wait: { type: 'boolean' },
  key: { type: 'string' },
  workspace: { type: 'string' },
  'base-url': { type: 'string' },
  help: { type: 'boolean', short: 'h' },
} as const;

class Usage extends Error {}

const readJson = async (file: string): Promise<unknown> => JSON.parse(await readFile(file, 'utf8'));

function pinOf(flags: { env?: string | undefined; version?: string | undefined }): Pin {
  if (flags.env && flags.version) throw new Usage('give --env or --version, not both');
  if (flags.env) {
    if (flags.env !== 'staging' && flags.env !== 'production') {
      throw new Usage('--env is staging or production');
    }
    return { environment: flags.env as Environment };
  }
  if (flags.version) {
    const version = Number(flags.version);
    if (!Number.isInteger(version) || version < 1) throw new Usage('--version is a number');
    return { version };
  }
  return { environment: 'production' };
}

async function documentOf(file: string, css: string | undefined): Promise<HtmlDocument> {
  const text = await readFile(file, 'utf8');
  const document: HtmlDocument =
    extname(file).toLowerCase() === '.json' ? (JSON.parse(text) as HtmlDocument) : { html: text };
  if (css) document.css = await readFile(css, 'utf8');
  return document;
}

function problems(list: Problem[], err: (text: string) => void, label: string) {
  for (const p of list) err(`${label} ${p.code}${p.path ? ` at ${p.path}` : ''}: ${p.message}`);
}

/** Runs one command; returns the exit code. */
export async function main(argv: string[], io: Io): Promise<number> {
  let parsed: ReturnType<typeof parseArgs<{ options: typeof OPTIONS; allowPositionals: true }>>;
  try {
    parsed = parseArgs({ args: argv, options: OPTIONS, allowPositionals: true });
  } catch (failure) {
    io.err(failure instanceof Error ? failure.message : String(failure));
    return 2;
  }
  const { values: flags, positionals: args } = parsed;
  if (flags.help || args.length === 0) {
    io.out(HELP);
    return 0;
  }
  const show = (value: unknown) => io.out(JSON.stringify(value, null, 2));
  try {
    const apiKey = flags.key ?? io.env.PAGELOOM_API_KEY;
    const workspaceId = flags.workspace ?? io.env.PAGELOOM_WORKSPACE_ID;
    const baseUrl = flags['base-url'] ?? io.env.PAGELOOM_BASE_URL;
    if (!apiKey) throw new Usage('set PAGELOOM_API_KEY or pass --key');
    if (!workspaceId) throw new Usage('set PAGELOOM_WORKSPACE_ID or pass --workspace');
    if (!baseUrl) throw new Usage('set PAGELOOM_BASE_URL or pass --base-url');
    const client = new Pageloom({
      apiKey,
      workspaceId,
      baseUrl,
      ...(io.fetch && { fetch: io.fetch }),
    });
    const save = async (bytes: Uint8Array, name: string | null, fallback: string) => {
      const file = flags.out ?? name ?? fallback;
      await writeFile(file, bytes);
      io.err(`wrote ${file} (${bytes.length} bytes)`);
    };
    const [command, sub, third] = args;
    const need = (value: string | undefined, what: string): string => {
      if (!value) throw new Usage(`${command}: ${what} is required`);
      return value;
    };

    switch (command) {
      case 'generate': {
        const templateId = need(sub, 'a template id');
        const pin = pinOf(flags);
        const data = await readJson(need(flags.data, '--data'));
        const pdf = await client.templates.generate(templateId, { ...pin, data });
        await save(pdf.bytes, pdf.fileName, `${templateId}.pdf`);
        return 0;
      }
      case 'validate': {
        const templateId = need(sub, 'a template id');
        const pin = pinOf(flags);
        const data = await readJson(need(flags.data, '--data'));
        const result = await client.templates.validate(templateId, {
          ...pin,
          data,
          ...(flags.layout && { layout: true }),
        });
        problems(result.errors, io.err, 'error');
        problems(result.warnings, io.err, 'warning');
        show(result);
        return result.ok ? 0 : 1;
      }
      case 'render':
      case 'preview': {
        const file = need(sub, 'a document file');
        const fallback = `${basename(file, extname(file))}.pdf`;
        const once = async () => {
          const document = await documentOf(file, flags.css);
          const data = flags.data ? await readJson(flags.data) : undefined;
          const pdf = await client.html.render({
            document,
            ...(data !== undefined && { data }),
          });
          problems(pdf.warnings, io.err, 'warning');
          await save(pdf.bytes, null, fallback);
        };
        if (command === 'render') {
          await once();
          return 0;
        }
        return await preview(once, [file, flags.css, flags.data], io);
      }
      case 'jobs': {
        if (sub === 'create') {
          const templateId = need(third, 'a template id');
          const records = await readJson(need(flags.records, '--records'));
          if (!Array.isArray(records)) throw new Usage('--records must be a JSON array');
          const output = flags.output ?? 'zip';
          if (output !== 'zip' && output !== 'merged') throw new Usage('--output is zip or merged');
          let job = await client.jobs.create({
            templateId,
            ...pinOf(flags),
            output,
            records,
            ...(flags['name-field'] && { nameField: flags['name-field'] }),
          });
          if (flags.wait) job = await client.jobs.wait(job.id);
          if (flags.wait && job.status === 'succeeded') {
            await save(await client.jobs.download(job), job.fileName, job.fileName);
          }
          show(job);
          return job.status === 'failed' ? 1 : 0;
        }
        if (sub === 'get') {
          const jobId = need(third, 'a job id');
          const job = flags.wait ? await client.jobs.wait(jobId) : await client.jobs.get(jobId);
          if (flags.out && job.status === 'succeeded') {
            await save(await client.jobs.download(job), job.fileName, job.fileName);
          }
          show(job);
          return job.status === 'failed' ? 1 : 0;
        }
        throw new Usage('jobs: create or get');
      }
      case 'templates': {
        if (sub === 'list') show(await client.templates.list());
        else if (sub === 'get') show(await client.templates.get(need(third, 'a template id')));
        else if (sub === 'export') {
          const id = need(third, 'a template id');
          const out = need(flags.out, '--out <file>');
          const version = flags.version === undefined ? undefined : Number(flags.version);
          if (version !== undefined && !(Number.isInteger(version) && version > 0)) {
            throw new Usage('--version is a published version number');
          }
          await writeFile(
            out,
            await client.templates.export(id, version === undefined ? {} : { version }),
          );
          io.err(`Saved ${out}\n`);
        } else throw new Usage('templates: list, get or export');
        return 0;
      }
      case 'import': {
        const file = need(sub, 'a file');
        const format = flags.format;
        if (
          format !== 'pdfme' &&
          format !== 'html' &&
          format !== 'pdf-form' &&
          format !== 'bundle'
        ) {
          throw new Usage('--format is pdfme, html, pdf-form or bundle');
        }
        const name = flags.name ?? basename(file, extname(file));
        let input: Parameters<typeof client.templates.import>[0];
        if (format === 'bundle') {
          const result = await client.templates.importBundle(
            flags.name ?? basename(file).replace(/\.pageloom\.zip$|\.zip$/i, ''),
            new Uint8Array(await readFile(file)),
          );
          problems(result.report.warnings, io.err, 'warning');
          show({ id: result.id, name: result.name, kind: result.kind, report: result.report });
          return 0;
        }
        if (format === 'pdf-form') {
          const asset = await client.assets.upload(await readFile(file), { name: basename(file) });
          input = { name, format, assetId: asset.id };
        } else if (format === 'pdfme' || extname(file).toLowerCase() === '.json') {
          input = { name, format, source: await readJson(file) };
        } else {
          input = { name, format, source: await readFile(file, 'utf8') };
        }
        const result = await client.templates.import(input);
        problems(result.report.warnings, io.err, 'warning');
        show({ id: result.id, name: result.name, kind: result.kind, report: result.report });
        return 0;
      }
      case 'assets': {
        if (sub === 'upload') {
          const file = need(third, 'a file');
          show(
            await client.assets.upload(await readFile(file), {
              name: flags.name ?? basename(file),
            }),
          );
        } else if (sub === 'list') {
          const all = [];
          for await (const asset of client.assets.all()) all.push(asset);
          show(all);
        } else throw new Usage('assets: upload or list');
        return 0;
      }
      case 'credits':
        show(await client.credits.get());
        return 0;
      default:
        throw new Usage(`unknown command ${command}; see pageloom --help`);
    }
  } catch (failure) {
    if (failure instanceof Usage) {
      io.err(failure.message);
      return 2;
    }
    if (failure instanceof PageloomError) {
      io.err(`${failure.code} (${failure.status}): ${failure.message}`);
      const listed = failure.details.errors;
      if (Array.isArray(listed)) problems(listed as Problem[], io.err, 'error');
      for (const field of failure.fields) io.err(`field ${field.path}: ${field.message}`);
      if (failure.requestId) io.err(`request id: ${failure.requestId}`);
      return 1;
    }
    const code = (failure as { code?: unknown } | null)?.code;
    if (code === 'ENOENT' || code === 'EISDIR' || failure instanceof SyntaxError) {
      io.err((failure as Error).message);
      return 2;
    }
    if (failure instanceof PageloomConnectionError) {
      io.err(failure.message);
      return 1;
    }
    throw failure;
  }
}

/** Renders now and again after each change to the files; ends when the signal aborts. */
async function preview(
  once: () => Promise<void>,
  files: Array<string | undefined>,
  io: Io,
): Promise<number> {
  const render = async () => {
    try {
      await once();
    } catch (failure) {
      if (failure instanceof PageloomError) io.err(`${failure.code}: ${failure.message}`);
      else if (failure instanceof Error) io.err(failure.message);
      else throw failure;
    }
  };
  await render();
  io.err('watching for changes (Ctrl+C to stop)');
  let timer: ReturnType<typeof setTimeout> | undefined;
  let running = Promise.resolve();
  const watchers = files
    .filter((f): f is string => Boolean(f))
    .map((file) =>
      watch(file, () => {
        clearTimeout(timer);
        // Editors write in bursts: render once they settle.
        timer = setTimeout(() => {
          running = running.then(render);
        }, 150);
      }),
    );
  await new Promise<void>((done) => {
    if (io.signal?.aborted) return done();
    io.signal?.addEventListener('abort', () => done(), { once: true });
  });
  clearTimeout(timer);
  for (const w of watchers) w.close();
  await running;
  return 0;
}
