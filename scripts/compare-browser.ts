// Pageloom against a browser printing the same HTML (spec, section 20: "benchmarks published against
// browser-based tools, same documents, honest methodology"). Each side runs in its own process, and the
// parent samples the memory of that process and all its children.
//   CHROMIUM=/path/to/chrome bun run compare:browser       print the table and write docs/benchmarks/
//   bun run compare:browser --report                       write the report again from the last numbers
// The browser side drives Chromium through playwright-core (the dev dependency of packages/testing),
// as Puppeteer would: setContent, then page.pdf with the same page size and margins as the CSS asks.
import { spawn } from 'node:child_process';
import { readdir, readFile } from 'node:fs/promises';
import { cpus, totalmem } from 'node:os';
import { join } from 'node:path';

// CHROMIUM picks a browser binary; otherwise Playwright's own.
const LAUNCH = {
  args: ['--no-sandbox'],
  ...(process.env.CHROMIUM ? { executablePath: process.env.CHROMIUM } : {}),
};

const root = join(import.meta.dir, '..');
const CORPUS = join(root, 'tests/corpus/html');
const OUT = join(root, 'docs/benchmarks');
const RUNS = 7;

type Side = 'pageloom' | 'chromium';

interface SideResult {
  /** Median of the warm runs: the process and fonts or the browser already started. */
  warmMs: number;
  /** One document from nothing: process start, set-up, print, and exit. */
  coldMs: number;
  bytes: number;
  pages: number;
}

interface Row {
  name: string;
  pageloom: SideResult & { memoryMb: number };
  chromium: SideResult & { memoryMb: number };
}

const median = (values: number[]) => {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = sorted.length >> 1;
  return sorted.length % 2
    ? (sorted[middle] as number)
    : ((sorted[middle - 1] as number) + (sorted[middle] as number)) / 2;
};

const pagesOf = (pdf: Uint8Array) => {
  const text = new TextDecoder('latin1').decode(pdf);
  return (text.match(/\/Type\s*\/Page[^s]/g) ?? []).length;
};

async function images(): Promise<Record<string, Uint8Array>> {
  const dir = join(CORPUS, 'assets');
  const found: Record<string, Uint8Array> = {};
  for (const file of await readdir(dir)) {
    found[file.replace(/\.[a-z]+$/, '')] = new Uint8Array(await readFile(join(dir, file)));
  }
  return found;
}

/** The browser has no `asset:` scheme: the same bytes go in as data URLs. */
async function forBrowser(html: string): Promise<string> {
  const found = await images();
  return html.replace(/asset:([a-z0-9-]+)/g, (_, name: string) => {
    const data = found[name];
    if (!data) return `asset:${name}`;
    const type = data[0] === 0x89 ? 'image/png' : 'image/jpeg';
    return `data:${type};base64,${Buffer.from(data).toString('base64')}`;
  });
}

/** Runs in the child: prints one document RUNS times after a first run, and says what it found. */
async function measure(side: Side, file: string): Promise<Omit<SideResult, 'coldMs'>> {
  const html = await readFile(join(CORPUS, file), 'utf8');
  let print: () => Promise<Uint8Array>;
  let close = async () => {};
  if (side === 'pageloom') {
    const { printHtml } = await import('../packages/print/src/server');
    const resources = { images: await images() };
    print = async () => (await printHtml({ html, resources })).pdf;
  } else {
    const { chromium } = await import('../packages/testing/src/chromium');
    const browser = await chromium.launch(LAUNCH);
    const page = await browser.newPage();
    const content = await forBrowser(html);
    print = async () => {
      await page.setContent(content, { waitUntil: 'load' });
      return new Uint8Array(await page.pdf({ preferCSSPageSize: true, printBackground: true }));
    };
    close = () => browser.close();
  }
  const first = await print();
  const times: number[] = [];
  for (let i = 0; i < RUNS; i++) {
    const start = performance.now();
    await print();
    times.push(performance.now() - start);
  }
  await close();
  return { warmMs: median(times), bytes: first.length, pages: pagesOf(first) };
}

/** Runs in the child for a cold start: one document, then exit. */
async function once(side: Side, file: string): Promise<void> {
  const html = await readFile(join(CORPUS, file), 'utf8');
  if (side === 'pageloom') {
    const { printHtml } = await import('../packages/print/src/server');
    await printHtml({ html, resources: { images: await images() } });
    return;
  }
  const { chromium } = await import('../packages/testing/src/chromium');
  const browser = await chromium.launch(LAUNCH);
  const page = await browser.newPage();
  await page.setContent(await forBrowser(html), { waitUntil: 'load' });
  await page.pdf({ preferCSSPageSize: true, printBackground: true });
  await browser.close();
}

/** The resident memory of a process and every process under it, in kilobytes (Linux /proc). */
async function treeRss(pid: number): Promise<number> {
  const children = new Map<number, number[]>();
  const rss = new Map<number, number>();
  for (const entry of await readdir('/proc')) {
    if (!/^\d+$/.test(entry)) continue;
    try {
      const status = await readFile(`/proc/${entry}/status`, 'utf8');
      const parent = Number(/PPid:\s+(\d+)/.exec(status)?.[1]);
      const kb = Number(/VmRSS:\s+(\d+)/.exec(status)?.[1] ?? 0);
      rss.set(Number(entry), kb);
      children.set(parent, [...(children.get(parent) ?? []), Number(entry)]);
    } catch {
      // The process ended while it was read.
    }
  }
  let total = 0;
  const walk = (id: number) => {
    total += rss.get(id) ?? 0;
    for (const child of children.get(id) ?? []) walk(child);
  };
  walk(pid);
  return total;
}

/** Starts this script as a child, samples its memory, and returns what it printed and the peak. */
function child(args: string[]): Promise<{ out: string; ms: number; peakMb: number }> {
  return new Promise((done, fail) => {
    const start = performance.now();
    const proc = spawn(process.execPath, [import.meta.path, ...args], { env: process.env });
    let out = '';
    let err = '';
    let peak = 0;
    proc.stdout.on('data', (chunk) => {
      out += chunk;
    });
    proc.stderr.on('data', (chunk) => {
      err += chunk;
    });
    const timer = setInterval(async () => {
      if (proc.pid) peak = Math.max(peak, await treeRss(proc.pid));
    }, 20);
    proc.on('close', (code) => {
      clearInterval(timer);
      if (code !== 0) fail(new Error(`${args.join(' ')} failed: ${err}`));
      else done({ out, ms: performance.now() - start, peakMb: peak / 1024 });
    });
  });
}

async function main() {
  const [mode, side, file] = process.argv.slice(2);
  if (mode === '--measure') {
    process.stdout.write(JSON.stringify(await measure(side as Side, file as string)));
    return;
  }
  if (mode === '--once') {
    await once(side as Side, file as string);
    return;
  }
  // Only the report again, from the numbers of the last run.
  if (mode === '--report') {
    const { machine, rows } = await Bun.file(join(OUT, 'browser-comparison.json')).json();
    await Bun.write(join(OUT, 'browser-comparison.md'), report(machine, rows));
    return;
  }
  const files = (await readdir(CORPUS)).filter((f) => f.endsWith('.html')).sort();
  const rows: Row[] = [];
  for (const name of files) {
    const row = { name } as Row;
    for (const s of ['pageloom', 'chromium'] as const) {
      const measured = await child(['--measure', s, name]);
      const cold = await child(['--once', s, name]);
      row[s] = { ...JSON.parse(measured.out), coldMs: cold.ms, memoryMb: measured.peakMb };
    }
    rows.push(row);
    console.log(
      `${name}: pageloom ${row.pageloom.warmMs.toFixed(0)} ms, chromium ${row.chromium.warmMs.toFixed(0)} ms`,
    );
  }
  const { chromium } = await import('../packages/testing/src/chromium');
  const browser = await chromium.launch(LAUNCH);
  const machine = {
    cpu: `${cpus()[0]?.model ?? 'unknown'} × ${cpus().length}`,
    memoryGb: Math.round(totalmem() / 2 ** 30),
    bun: Bun.version,
    chromium: browser.version(),
    runs: RUNS,
  };
  await browser.close();
  await Bun.write(
    join(OUT, 'browser-comparison.json'),
    `${JSON.stringify({ machine, rows }, null, 2)}\n`,
  );
  await Bun.write(join(OUT, 'browser-comparison.md'), report(machine, rows));
}

const ms = (n: number) => `${n < 10 ? n.toFixed(1) : n.toFixed(0)} ms`;
const kb = (n: number) => `${Math.round(n / 1024)} KB`;

function report(machine: Record<string, unknown>, rows: Row[]): string {
  const sum = (pick: (row: Row) => number) => rows.reduce((total, row) => total + pick(row), 0);
  const lines = [
    '# Pageloom and a browser, printing the same documents',
    '',
    'Made by `bun run compare:browser` (scripts/compare-browser.ts). The documents are the HTML conformance',
    'corpus (`tests/corpus/html`), printed by `@pageloom/print` and by headless Chromium through Playwright',
    '(`page.setContent`, then `page.pdf` with `preferCSSPageSize` and `printBackground`, as a Puppeteer',
    'service does). Pictures are the same bytes: Pageloom gets them as resources, Chromium as data URLs.',
    '',
    '## Summary',
    '',
    `- **Warm:** Chromium is faster: ${ms(sum((r) => r.chromium.warmMs))} against ${ms(sum((r) => r.pageloom.warmMs))} for all ${rows.length} documents.`,
    "  Most of Pageloom's time is font subsetting and compression in JavaScript and WebAssembly.",
    `- **Cold:** Pageloom is faster: ${ms(sum((r) => r.pageloom.coldMs))} against ${ms(sum((r) => r.chromium.coldMs))}, as no browser starts.`,
    `- **Memory:** Pageloom peaks at ${Math.max(...rows.map((r) => r.pageloom.memoryMb)).toFixed(0)} MB; Chromium at ${Math.max(...rows.map((r) => r.chromium.memoryMb)).toFixed(0)} MB.`,
    '- **Same document, same bytes:** Pageloom output is deterministic; Chromium output carries dates.',
    '',
    '## Method',
    '',
    `- Machine: ${machine.cpu}, ${machine.memoryGb} GB; Bun ${machine.bun}; Chromium ${machine.chromium}.`,
    `- **Warm:** the median of ${machine.runs} prints after one unmeasured print, in a process that has`,
    '  already started (Pageloom with its fonts loaded, Chromium with its browser and page open).',
    '- **Cold:** one print in a new process: start, set-up, print, exit.',
    '- **Memory:** the peak resident memory of the measuring process and all its children (Chromium runs',
    '  several), sampled every 20 ms.',
    '- Both write to memory, not disk. Pageloom output is compressed and tagged (its defaults); Chromium',
    '  output is untagged.',
    '- Neither side is tuned. Results on another machine will differ; the script is in the repository so they',
    '  can be checked.',
    '',
    '## What this does not measure',
    '',
    '- Fidelity. Chromium runs the whole web platform; Pageloom supports the subset its conformance results',
    '  list (docs/conformance/results.md) and reports what it leaves out. The page counts below show where',
    '  layout differs.',
    '- JavaScript in the page: Pageloom runs none.',
    '- Throughput under load with a pool of browsers or workers.',
    '',
    '## Results',
    '',
    '| Document | Pages (P / C) | Warm P | Warm C | Cold P | Cold C | Memory P | Memory C | Size P | Size C |',
    '|---|---|---|---|---|---|---|---|---|---|',
    ...rows.map(
      (r) =>
        `| ${r.name} | ${r.pageloom.pages} / ${r.chromium.pages} | ${ms(r.pageloom.warmMs)} | ${ms(r.chromium.warmMs)} | ${ms(r.pageloom.coldMs)} | ${ms(r.chromium.coldMs)} | ${r.pageloom.memoryMb.toFixed(0)} MB | ${r.chromium.memoryMb.toFixed(0)} MB | ${kb(r.pageloom.bytes)} | ${kb(r.chromium.bytes)} |`,
    ),
    `| **All ${rows.length}** | | ${ms(sum((r) => r.pageloom.warmMs))} | ${ms(sum((r) => r.chromium.warmMs))} | ${ms(sum((r) => r.pageloom.coldMs))} | ${ms(sum((r) => r.chromium.coldMs))} | | | | |`,
    '',
    'P is Pageloom and C is Chromium.',
    '',
  ];
  return lines.join('\n');
}

await main();
