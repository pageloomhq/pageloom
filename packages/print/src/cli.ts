#!/usr/bin/env bun
// The print CLI (Bun and Node): `pageloom-print in.html -o out.pdf --size A4 --margin "30mm 18mm"`
// (spec, sections 2 and 13). Flags win over `--options print.json`. No network: remote images stay out.
import { realpathSync } from 'node:fs';
import { readFile, writeFile } from 'node:fs/promises';
import { basename, dirname, extname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { fromPuppeteerOptions, type PuppeteerPdfOptions } from './compat/puppeteer';
import { fromWkhtmltopdfArgs } from './compat/wkhtmltopdf';
import { PrintError, type PrintWarning } from './errors';
import { createPrintServer } from './http';
import type { FontInput, Length, Margins, PrintOptions } from './options';
import { printHtml } from './server';

export const USAGE = `Usage: pageloom-print <in.html> [-o out.pdf] [options]
       pageloom-print wkhtmltopdf [wkhtmltopdf flags] <in.html> <out.pdf>
       pageloom-print serve [--port 3000] [--host 127.0.0.1] [--workers n]
         (HTTP server; set PAGELOOM_PRINT_TOKEN to require a bearer token)

  -o, --output <file>     PDF to write (default: the input with .pdf)
      --options <file>    print options as JSON; flags win over it
      --puppeteer-options <file>  Puppeteer page.pdf() options as JSON (under --options)
      --size <size>       A4, Letter, ... or "<width> <height>" such as "210mm 297mm"
      --landscape         turn the page
      --margin <m>        CSS shorthand: "20mm", "30mm 18mm", up to four lengths
      --bleed <length>    print past each edge, to be cut off, such as "3mm"
      --crop-marks        lines at the corners where the sheet is cut
      --header <file>     header HTML
      --footer <file>     footer HTML
      --css <file>        extra style sheet (repeatable)
      --font <file>       TrueType or OpenType font (repeatable)
      --asset <name=file> image for src="asset:name" (repeatable)
      --data <file>       JSON data for {{}} templates in the HTML, header and footer
      --prepend <file>    PDF whose pages go first, as they are (repeatable)
      --append <file>     PDF whose pages go last, as they are (repeatable)
      --title <text>      document title
      --lang <tag>        document language, such as en
      --linearize         fast web view: the first page shows before the rest of the file arrives
      --cmyk              every colour and picture as printer inks (no colour management)
      --sign-cert <file>  sign with this certificate (DER or PEM; a PEM chain may follow it)
      --sign-key <file>   the certificate's private key (PKCS #8, PKCS #1 or SEC 1; DER or PEM)
      --sign-reason <text>  the reason the signature gives
  -q, --quiet             no warnings on stderr
  -h, --help              this help
`;

/** What the CLI reads, writes and reports through, so tests can run it without a terminal. */
export interface CliIo {
  read(path: string): Promise<Uint8Array>;
  write(path: string, data: Uint8Array): Promise<void>;
  out(text: string): void;
  err(text: string): void;
  print(options: PrintOptions): ReturnType<typeof printHtml>;
}

const nodeIo: CliIo = {
  read: async (path) => new Uint8Array(await readFile(path)),
  write: (path, data) => writeFile(path, data),
  out: (text) => process.stdout.write(text),
  err: (text) => process.stderr.write(text),
  print: printHtml,
};

class UsageError extends Error {}

type PageSize = NonNullable<NonNullable<PrintOptions['page']>['size']>;

/** A size flag: a preset name, or two lengths. */
export function sizeFlag(value: string): PageSize {
  const parts = value.trim().split(' ').filter(Boolean);
  if (parts.length === 1) return parts[0] as PageSize;
  if (parts.length === 2) {
    const [width, height] = parts.map(lengthFlag) as [Length, Length];
    return { width, height };
  }
  throw new UsageError(`--size takes a name or two lengths, not "${value}"`);
}

const lengthFlag = (part: string): Length => {
  const number = Number(part);
  return (Number.isFinite(number) ? number : part) as Length;
};

/** A margin flag, as the CSS shorthand reads one to four lengths. */
export function marginFlag(value: string): Margins {
  const parts = value.trim().split(' ').filter(Boolean).map(lengthFlag);
  const [top, right = top, bottom = top, left = right] = parts;
  if (parts.length < 1 || parts.length > 4 || top === undefined) {
    throw new UsageError(`--margin takes one to four lengths, not "${value}"`);
  }
  return { top, right, bottom, left } as Margins;
}

const text = (bytes: Uint8Array) => new TextDecoder().decode(bytes);

/** Runs the CLI; the exit code: 0 printed, 1 the print failed, 2 a usage error. */
export async function runCli(args: readonly string[], io: CliIo = nodeIo): Promise<number> {
  if (args[0] === 'wkhtmltopdf') return runWkhtmltopdf(args.slice(1), io);
  if (args[0] === 'serve') return runServe(args.slice(1), io);
  let parsed: ReturnType<typeof parse>;
  try {
    parsed = parse(args);
  } catch (error) {
    io.err(`${(error as Error).message}\n\n${USAGE}`);
    return 2;
  }
  const { values, positionals } = parsed;
  if (values.help) {
    io.out(USAGE);
    return 0;
  }
  const input = positionals[0];
  if (input === undefined || positionals.length > 1) {
    io.err(`Give one HTML file.\n\n${USAGE}`);
    return 2;
  }
  const output = values.output ?? defaultOutput(input);
  return printed(io, output, values.quiet === true, async (warnings) =>
    optionsOf(input, values, io, warnings),
  );
}

const defaultOutput = (input: string) =>
  join(dirname(input), `${basename(input, extname(input))}.pdf`);

/** Prints the options `make` gives and writes the PDF; warnings of the options come first. */
async function printed(
  io: CliIo,
  output: string,
  quiet: boolean,
  make: (warnings: PrintWarning[]) => Promise<PrintOptions>,
): Promise<number> {
  try {
    const warnings: PrintWarning[] = [];
    const options = await make(warnings);
    const result = await io.print(options);
    await io.write(output, result.pdf);
    if (!quiet) {
      for (const warning of [...warnings, ...result.warnings])
        io.err(`warning ${warning.code}: ${warning.message}\n`);
    }
    io.out(`${output}: ${result.pages} page${result.pages === 1 ? '' : 's'}\n`);
    return 0;
  } catch (error) {
    if (error instanceof UsageError) {
      io.err(`${error.message}\n\n${USAGE}`);
      return 2;
    }
    const code = error instanceof PrintError ? `${error.code}: ` : '';
    io.err(`error ${code}${(error as Error).message}\n`);
    return 1;
  }
}

/** `pageloom-print serve`: the HTTP print server (adr/0111), until SIGINT or SIGTERM. */
async function runServe(args: readonly string[], io: CliIo): Promise<number> {
  let values: { port?: string; host?: string; workers?: string };
  try {
    ({ values } = parseArgs({
      args: [...args],
      strict: true,
      options: {
        port: { type: 'string' },
        host: { type: 'string' },
        workers: { type: 'string' },
      },
    }));
  } catch (error) {
    io.err(`${(error as Error).message}\n\n${USAGE}`);
    return 2;
  }
  const port = Number(values.port ?? process.env.PORT ?? '3000');
  const workers = values.workers === undefined ? undefined : Number(values.workers);
  if (!Number.isInteger(port) || port < 0 || port > 65535) {
    io.err('--port takes a whole number from 0 to 65535\n');
    return 2;
  }
  const token = process.env.PAGELOOM_PRINT_TOKEN || undefined;
  let server: ReturnType<typeof createPrintServer>;
  try {
    server = createPrintServer({
      ...(workers === undefined ? {} : { workers }),
      ...(token === undefined ? {} : { token }),
    });
  } catch (error) {
    io.err(`${(error as Error).message}\n`);
    return 2;
  }
  const host = values.host ?? '127.0.0.1';
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, host, resolve);
  });
  const address = server.address();
  const shown = typeof address === 'object' && address ? address.port : port;
  io.out(`pageloom-print serving on http://${host}:${shown}${token ? ' (token required)' : ''}\n`);
  await new Promise<void>((resolve) => {
    const stop = () => server.close(() => resolve());
    process.once('SIGINT', stop);
    process.once('SIGTERM', stop);
  });
  return 0;
}

/** `pageloom-print wkhtmltopdf [its flags] in.html out.pdf`: wkhtmltopdf's command line (adr/0109). */
async function runWkhtmltopdf(args: readonly string[], io: CliIo): Promise<number> {
  const call = fromWkhtmltopdfArgs(args);
  const { input } = call;
  if (input === undefined) {
    io.err(`Give an HTML file, as for wkhtmltopdf.\n\n${USAGE}`);
    return 2;
  }
  const quiet = args.includes('-q') || args.includes('--quiet');
  return printed(io, call.output ?? defaultOutput(input), quiet, async (warnings) => {
    warnings.push(...call.warnings);
    const html = (path: string) => io.read(path).then(text);
    const options: PrintOptions = { ...call.options, html: await html(input) };
    if (call.headerHtml !== undefined) {
      options.header = { ...options.header, html: await html(call.headerHtml) };
    }
    if (call.footerHtml !== undefined) {
      options.footer = { ...options.footer, html: await html(call.footerHtml) };
    }
    return options;
  });
}

function parse(args: readonly string[]) {
  return parseArgs({
    args: [...args],
    allowPositionals: true,
    strict: true,
    options: {
      output: { type: 'string', short: 'o' },
      options: { type: 'string' },
      'puppeteer-options': { type: 'string' },
      size: { type: 'string' },
      landscape: { type: 'boolean' },
      margin: { type: 'string' },
      bleed: { type: 'string' },
      'crop-marks': { type: 'boolean' },
      header: { type: 'string' },
      footer: { type: 'string' },
      css: { type: 'string', multiple: true },
      font: { type: 'string', multiple: true },
      asset: { type: 'string', multiple: true },
      data: { type: 'string' },
      prepend: { type: 'string', multiple: true },
      append: { type: 'string', multiple: true },
      title: { type: 'string' },
      lang: { type: 'string' },
      linearize: { type: 'boolean' },
      cmyk: { type: 'boolean' },
      'sign-cert': { type: 'string' },
      'sign-key': { type: 'string' },
      'sign-reason': { type: 'string' },
      quiet: { type: 'boolean', short: 'q' },
      help: { type: 'boolean', short: 'h' },
    },
  });
}

type Values = ReturnType<typeof parse>['values'];

async function optionsOf(
  input: string,
  values: Values,
  io: CliIo,
  warnings: PrintWarning[],
): Promise<PrintOptions> {
  let base: PrintOptions = { html: '' };
  if (values['puppeteer-options'] !== undefined) {
    const path = values['puppeteer-options'];
    let given: unknown;
    try {
      given = JSON.parse(text(await io.read(path)));
    } catch (error) {
      throw new UsageError(`--puppeteer-options ${path}: ${(error as Error).message}`);
    }
    if (typeof given !== 'object' || given === null || Array.isArray(given)) {
      throw new UsageError(`--puppeteer-options ${path}: not a JSON object`);
    }
    const mapped = fromPuppeteerOptions(given as PuppeteerPdfOptions);
    warnings.push(...mapped.warnings);
    base = { ...mapped.options, html: '' };
  }
  if (values.options !== undefined) {
    let found: unknown;
    try {
      found = JSON.parse(text(await io.read(values.options)));
    } catch (error) {
      throw new UsageError(`--options ${values.options}: ${(error as Error).message}`);
    }
    if (typeof found !== 'object' || found === null || Array.isArray(found)) {
      throw new UsageError(`--options ${values.options}: not a JSON object`);
    }
    // Its page settings stand over those from Puppeteer's, one by one.
    const own = found as PrintOptions;
    base = {
      ...base,
      ...own,
      ...((base.page || own.page) && { page: { ...base.page, ...own.page } }),
    };
  }
  const page = { ...base.page };
  if (values.size !== undefined) page.size = sizeFlag(values.size);
  if (values.landscape) page.orientation = 'landscape';
  if (values.margin !== undefined) page.margins = marginFlag(values.margin);
  if (values.bleed !== undefined) page.bleed = values.bleed as Length;
  if (values['crop-marks']) page.cropMarks = true;
  const assets: Record<string, Uint8Array> = { ...base.resources?.images };
  for (const asset of values.asset ?? []) {
    const equals = asset.indexOf('=');
    if (equals < 1) throw new UsageError(`--asset takes name=file, not "${asset}"`);
    assets[asset.slice(0, equals)] = await io.read(asset.slice(equals + 1));
  }
  const fonts: FontInput[] = [...(base.resources?.fonts ?? [])];
  for (const font of values.font ?? []) fonts.push({ data: await io.read(font) });
  const css = [...[base.css ?? []].flat()];
  for (const sheet of values.css ?? []) css.push(text(await io.read(sheet)));
  const html = (path: string) => io.read(path).then(text);
  const json = async (path: string) => {
    try {
      return JSON.parse(text(await io.read(path)));
    } catch (error) {
      throw new UsageError(`--data ${path}: ${(error as Error).message}`);
    }
  };
  const signing = [values['sign-cert'], values['sign-key']];
  if (signing.some((v) => v !== undefined) && signing.some((v) => v === undefined)) {
    throw new UsageError('--sign-cert and --sign-key go together');
  }
  if (values['sign-reason'] !== undefined && values['sign-cert'] === undefined) {
    throw new UsageError('--sign-reason needs --sign-cert and --sign-key');
  }
  const files = (paths: string[] | undefined) =>
    Promise.all((paths ?? []).map((path) => io.read(path)));
  return {
    ...base,
    html: await html(input),
    ...(css.length > 0 && { css }),
    ...(Object.keys(page).length > 0 && { page }),
    ...(values.header !== undefined && { header: { html: await html(values.header) } }),
    ...(values.footer !== undefined && { footer: { html: await html(values.footer) } }),
    ...((fonts.length > 0 || Object.keys(assets).length > 0) && {
      resources: { ...base.resources, fonts, images: assets },
    }),
    ...(values.data !== undefined && { data: await json(values.data) }),
    ...(values.prepend !== undefined && { prepend: await files(values.prepend) }),
    ...(values.append !== undefined && { append: await files(values.append) }),
    ...((values.title !== undefined || values.lang !== undefined) && {
      metadata: {
        ...base.metadata,
        ...(values.title !== undefined && { title: values.title }),
        ...(values.lang !== undefined && { language: values.lang }),
      },
    }),
    ...((values['sign-cert'] !== undefined || values.linearize || values.cmyk) && {
      output: {
        ...base.output,
        ...(values.linearize && { linearized: true }),
        ...(values.cmyk && { color: 'cmyk' as const }),
        ...(values['sign-cert'] !== undefined && {
          signature: {
            certificate: await io.read(values['sign-cert']),
            key: await io.read(values['sign-key'] as string),
            ...(values['sign-reason'] !== undefined && { reason: values['sign-reason'] }),
          },
        }),
      },
    }),
  };
}

/** Whether this file is the program being run (Bun, and Node before `import.meta.main`). */
function isMain(): boolean {
  if (import.meta.main !== undefined) return import.meta.main;
  const script = process.argv[1];
  return script !== undefined && realpathSync(script) === fileURLToPath(import.meta.url);
}

if (isMain()) {
  process.exitCode = await runCli(process.argv.slice(2), nodeIo);
}
