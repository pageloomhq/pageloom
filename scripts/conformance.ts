// The conformance suite (spec, section 17): every corpus document printed through `@pageloom/print`, by
// category, with what it warns, whether two runs give the same bytes, and whether PDF/A-2b holds (adr/0125).
//   bun run conformance            print the results and write docs/conformance/results.{json,md}
//   bun run conformance --check    fail if the results differ from docs/conformance/results.json
// PDF/A is checked with veraPDF where VERAPDF names its command; otherwise it is "not checked".
import { spawnSync } from 'node:child_process';
import { mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fromPuppeteerOptions, type PuppeteerPdfOptions } from '../packages/print/src/index';
import type { PrintOptions } from '../packages/print/src/options';
import { printHtml } from '../packages/print/src/server';

const root = join(import.meta.dir, '..');
const corpus = join(root, 'tests/corpus');
const OUT = join(root, 'docs/conformance');

export interface ConformanceCase {
  category: string;
  name: string;
  options: () => Promise<PrintOptions>;
  /** What mapping the options already warned of, such as Puppeteer options with no match. */
  mapped?: () => string[];
  /** Set where the document cannot be PDF/A, with the reason. */
  noPdfA?: string;
}

export interface ConformanceResult {
  category: string;
  name: string;
  pages: number;
  /** Two runs gave the same bytes. */
  deterministic: boolean;
  /** Warnings, as `code: message`, in order. */
  warnings: string[];
  pdfA: 'pass' | 'fail' | 'not checked' | 'not applicable';
  /** PDF/UA-1, checked on the same file, which is printed with a title and a language (adr/0174). */
  pdfUA: 'pass' | 'fail' | 'not checked' | 'not applicable';
  error?: string;
}

const read = (path: string) => Bun.file(path).text();

async function htmlImages(): Promise<Record<string, Uint8Array>> {
  const dir = join(corpus, 'html/assets');
  const images: Record<string, Uint8Array> = {};
  for (const file of await readdir(dir)) {
    images[file.replace(/\.[a-z]+$/, '')] = await Bun.file(join(dir, file)).bytes();
  }
  return images;
}

/** Every case, in a fixed order. */
export async function conformanceCases(): Promise<ConformanceCase[]> {
  const cases: ConformanceCase[] = [];
  const images = await htmlImages();
  const htmlFiles = (await readdir(join(corpus, 'html'))).filter((f) => f.endsWith('.html')).sort();
  for (const file of htmlFiles) {
    cases.push({
      category: 'HTML documents and images',
      name: file,
      options: async () => ({
        html: await read(join(corpus, 'html', file)),
        resources: { images },
      }),
    });
  }
  const print: [string, string, Omit<PrintOptions, 'html'>][] = [
    ['Paged.js print CSS', 'minutes.html', {}],
    ['Paged.js print CSS', 'css-v2.html', {}],
    ['MathML and LaTeX', 'math.html', { page: { size: 'A4', margins: '20mm' } }],
    ['MathML and LaTeX', 'mathml.html', { page: { size: 'A4', margins: '20mm' } }],
    ['Fonts and scripts', 'emoji.html', {}],
  ];
  for (const [category, file, options] of print) {
    cases.push({
      category,
      name: file,
      options: async () => ({ ...options, html: await read(join(corpus, 'print', file)) }),
    });
  }
  // Every script of the text corpus on one page, but those no font covers yet.
  const failures: Record<string, string> = await Bun.file(
    join(corpus, 'expected-failures.json'),
  ).json();
  const scripts = (await readdir(join(corpus, 'text')))
    .filter((f) => f.endsWith('.txt') && !failures[f.slice(0, -4)])
    .sort();
  cases.push({
    category: 'Fonts and scripts',
    name: `${scripts.length} scripts`,
    options: async () => {
      const lines = await Promise.all(
        scripts.map(async (f) => {
          const text = (await read(join(corpus, 'text', f))).trim();
          const escaped = text.replaceAll('&', '&amp;').replaceAll('<', '&lt;');
          return `<p><b>${f.slice(0, -4)}</b> ${escaped}</p>`;
        }),
      );
      return { html: `<!DOCTYPE html><html><body>${lines.join('')}</body></html>` };
    },
  });
  const puppeteer: { file: string; options: PuppeteerPdfOptions }[] = await Bun.file(
    join(corpus, 'conformance/puppeteer.json'),
  ).json();
  for (const [i, { file, options }] of puppeteer.entries()) {
    cases.push({
      category: 'Puppeteer page.pdf() options',
      name: `${file} #${i + 1}`,
      options: async () => ({
        ...fromPuppeteerOptions(options).options,
        html: await read(join(corpus, 'conformance', file)),
      }),
      mapped: () =>
        fromPuppeteerOptions(options).warnings.map(({ code, message }) => `${code}: ${message}`),
    });
  }
  return cases;
}

const hex = (bytes: Uint8Array) => new Bun.CryptoHasher('sha256').update(bytes).digest('hex');

function veraPdf(path: string, flavour = '2b'): 'pass' | 'fail' | 'not checked' {
  const command = process.env.VERAPDF;
  if (!command) return 'not checked';
  const run = spawnSync(command, ['-f', flavour, '--format', 'text', path], { encoding: 'utf8' });
  if (run.stdout.includes(`PASS ${path}`)) return 'pass';
  if (run.stdout.includes(`FAIL ${path}`)) return 'fail';
  throw new Error(`veraPDF gave no result for ${path}: ${run.stderr.slice(0, 300)}`);
}

/** Prints one case: twice as asked, once as PDF/A-2b. */
export async function runCase(item: ConformanceCase, scratch: string): Promise<ConformanceResult> {
  const base = { category: item.category, name: item.name };
  try {
    const options = await item.options();
    const first = await printHtml(options);
    const second = await printHtml(options);
    let pdfA: ConformanceResult['pdfA'] = 'not applicable';
    let pdfUA: ConformanceResult['pdfUA'] = 'not applicable';
    if (!item.noPdfA) {
      // Accessible as well, where the output is tagged: a title and a language, if none is given.
      const accessible = options.output?.tagged !== false;
      const archived = await printHtml({
        ...options,
        ...(accessible && {
          metadata: { title: item.name, language: 'en', ...options.metadata },
        }),
        output: { ...options.output, pdfA: '2b', ...(accessible && { pdfUA: '1' as const }) },
      });
      const path = join(scratch, `${hex(new TextEncoder().encode(item.name)).slice(0, 12)}.pdf`);
      await Bun.write(path, archived.pdf);
      pdfA = veraPdf(path);
      if (accessible) pdfUA = veraPdf(path, 'ua1');
    }
    return {
      ...base,
      pages: first.pages,
      deterministic: hex(first.pdf) === hex(second.pdf),
      warnings: [
        ...(item.mapped?.() ?? []),
        ...first.warnings.map(({ code, message }) => `${code}: ${message}`),
      ],
      pdfA,
      pdfUA,
    };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return {
      ...base,
      pages: 0,
      deterministic: false,
      warnings: [],
      pdfA: 'not applicable',
      pdfUA: 'not applicable',
      error: message,
    };
  }
}

function report(results: readonly ConformanceResult[]): string {
  const ok = results.filter((r) => !r.error && r.deterministic);
  const lines = [
    '# Conformance results',
    '',
    'Made by `bun run conformance` (adr/0125). Every document of the corpus is printed with `printHtml` and the',
    'bundled fonts; "warnings" are what the printer reports it left out or changed. Same bytes: two runs gave',
    'identical files. PDF/A-2b and PDF/UA-1: the same document printed with `output.pdfA: "2b"` and, where tagged,',
    '`output.pdfUA: "1"` (with a title and the language `en` unless it names its own), checked with veraPDF.',
    '',
    `${ok.length} of ${results.length} documents print, with the same bytes each time.`,
    '',
  ];
  for (const category of [...new Set(results.map((r) => r.category))]) {
    lines.push(
      `## ${category}`,
      '',
      '| Document | Pages | Same bytes | PDF/A-2b | PDF/UA-1 | Warnings |',
      '|---|---|---|---|---|---|',
    );
    for (const r of results.filter((r) => r.category === category)) {
      const warned = r.error
        ? `**Failed:** ${r.error}`
        : r.warnings.length === 0
          ? 'none'
          : r.warnings.map((w) => w.replaceAll('|', '\\|')).join('<br>');
      lines.push(
        `| ${r.name} | ${r.pages} | ${r.deterministic ? 'yes' : 'no'} | ${r.pdfA} | ${r.pdfUA} | ${warned} |`,
      );
    }
    lines.push('');
  }
  return `${lines.join('\n')}\n`;
}

if (import.meta.main) {
  const check = process.argv.includes('--check');
  const scratch = await mkdtemp(join(tmpdir(), 'conformance-'));
  const results: ConformanceResult[] = [];
  try {
    for (const item of await conformanceCases()) {
      const result = await runCase(item, scratch);
      results.push(result);
      const state = result.error
        ? `failed: ${result.error}`
        : `${result.pages} page(s), ${result.warnings.length} warning(s), PDF/A ${result.pdfA}, PDF/UA ${result.pdfUA}`;
      console.log(`${result.category} / ${result.name}: ${state}`);
    }
  } finally {
    await rm(scratch, { recursive: true, force: true });
  }
  // Without veraPDF, PDF/A results are not compared: they were recorded where it ran.
  const comparable = (list: readonly ConformanceResult[]) =>
    JSON.stringify(list.map(({ pdfA: _, pdfUA: __, ...rest }) => rest));
  const json = `${JSON.stringify(results, null, 2)}\n`;
  if (check) {
    const recorded: ConformanceResult[] = await Bun.file(join(OUT, 'results.json')).json();
    const now = process.env.VERAPDF ? JSON.stringify(results) : comparable(results);
    const before = process.env.VERAPDF ? JSON.stringify(recorded) : comparable(recorded);
    if (now !== before) {
      console.error(
        'conformance: the results changed; run `bun run conformance` and review the diff',
      );
      process.exit(1);
    }
    console.log('conformance: results unchanged');
  } else {
    if (!process.env.VERAPDF) {
      console.error('conformance: set VERAPDF to the veraPDF command to record PDF/A results');
      process.exit(1);
    }
    await Bun.write(join(OUT, 'results.json'), json);
    await Bun.write(join(OUT, 'results.md'), report(results));
  }
  if (results.some((r) => r.error || !r.deterministic)) process.exitCode = 1;
}
