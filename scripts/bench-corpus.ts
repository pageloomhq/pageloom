// The benchmark corpus: renders documents with the real blocks and fonts, a warm worker's way (fonts parsed
// once), and checks the time, memory and output hash against bench/budgets.json and bench/baseline.json.
//   bun run bench:corpus [--save]   print the numbers; --save records them as the baseline
//   bun run check:bench             fail if a budget is exceeded, a time regressed or an output changed
// Each case runs in its own process, so that memory and compiled code are not shared between cases.
import { cpus } from 'node:os';
import { join } from 'node:path';
import { build, type JsonValue } from '../packages/core/src/index';
import { createFontCache, type Stage, writeDocument } from '../packages/engine/src/index';
import { allFontOptions } from './all-fonts';

const root = join(import.meta.dir, '..');
const GOLDEN = join(root, 'tests/golden');

export interface Measured {
  /** The median time to write the whole document, in milliseconds. */
  ms: number;
  /** The median time of each stage, as the render report gives them. */
  stages: Partial<Record<Stage, number>>;
  /** The largest the process grew to, in megabytes. */
  memoryMb: number;
  /** SHA-256 of the PDF, the same in every run. */
  hash: string;
  pages: number;
}

export interface Budget {
  maxMs: number;
  maxMemoryMb: number;
}

export interface Baseline extends Measured {
  /** Why the numbers are as they are, for the commit that last changed them. */
  reason?: string;
}

export interface BaselineFile {
  /** The machine the times were taken on: times are only compared with times from the same kind. */
  machine: string;
  /** How much slower than the baseline a run may be, as a share of it. */
  tolerance: number;
  cases: Record<string, Baseline>;
}

export interface BudgetFile {
  cases: Record<string, Budget>;
  /** Documents of the performance plan that wait for the items that make them possible. */
  pending: Record<string, string>;
}

export const median = (values: readonly number[]): number => {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = sorted.length >> 1;
  return sorted.length % 2
    ? (sorted[middle] as number)
    : ((sorted[middle - 1] as number) + (sorted[middle] as number)) / 2;
};

/** What is wrong with the measurements, one line each: what is broken, and what is only slow. */
export function findings(
  measured: Record<string, Measured>,
  budgets: BudgetFile,
  baseline: BaselineFile | undefined,
  machine: string,
): { broken: string[]; slow: string[] } {
  const broken: string[] = [];
  const slow: string[] = [];
  for (const [name, now] of Object.entries(measured)) {
    const budget = budgets.cases[name];
    if (!budget) {
      broken.push(`${name}: no budget`);
      continue;
    }
    if (now.ms > budget.maxMs)
      slow.push(`${name}: ${now.ms.toFixed(1)} ms, budget ${budget.maxMs} ms`);
    if (now.memoryMb > budget.maxMemoryMb) {
      broken.push(`${name}: ${now.memoryMb.toFixed(0)} MB, budget ${budget.maxMemoryMb} MB`);
    }
    const before = baseline?.cases[name];
    if (!before) {
      broken.push(`${name}: no baseline: run bench:corpus --save`);
      continue;
    }
    // The output is the same wherever it is made.
    if (now.hash !== before.hash) {
      broken.push(
        `${name}: the output changed (${now.hash.slice(0, 12)}, baseline ${before.hash.slice(0, 12)})`,
      );
    }
    // Times only mean something next to times from the same kind of machine.
    if (baseline?.machine === machine && now.ms > before.ms * (1 + baseline.tolerance)) {
      slow.push(
        `${name}: ${now.ms.toFixed(1)} ms is over ${before.ms.toFixed(1)} ms by more than ${baseline.tolerance * 100}%`,
      );
    }
  }
  for (const name of Object.keys(budgets.cases)) {
    if (!(name in measured)) broken.push(`${name}: has a budget but was not measured`);
  }
  return { broken, slow };
}

/** Every problem, one line each. */
export function problems(
  measured: Record<string, Measured>,
  budgets: BudgetFile,
  baseline: BaselineFile | undefined,
  machine: string,
): string[] {
  const { broken, slow } = findings(measured, budgets, baseline, machine);
  return [...broken, ...slow];
}

// ---- The corpus ----

interface Case {
  template: unknown;
  data: JsonValue;
}

const readFolder = async (name: string): Promise<Case> => ({
  template: await Bun.file(join(GOLDEN, name, 'template.json')).json(),
  data: await Bun.file(join(GOLDEN, name, 'data.json')).json(),
});

/** The invoice of the golden tests with this many rows. */
async function invoice(rows: number): Promise<Case> {
  const { template } = await readFolder('invoice-values');
  const items = Array.from({ length: rows }, (_, i) => ({
    name: `Item ${i + 1} of the order`,
    qty: (i % 9) + 1,
    price: 10 + (i % 17) * 3.5,
    amount: ((i % 9) + 1) * (10 + (i % 17) * 3.5),
  }));
  return {
    template,
    data: { number: 'INV-2041', date: '2026-12-04', due: '2027-01-03', rate: 0.18, items },
  };
}

/** A table of 60 columns and 40 rows on a page wide enough for it. */
function wideTable(): Case {
  const columns = Array.from({ length: 60 }, (_, i) => ({
    header: [{ r: 'text', text: `C${i + 1}` }],
    path: `c${i}`,
    width: 44,
  }));
  const rows = Array.from({ length: 40 }, (_, r) =>
    Object.fromEntries(Array.from({ length: 60 }, (_, c) => [`c${c}`, `${r * 60 + c}`])),
  );
  const table = build.block({ t: 'table', id: 'wide', binding: 'rows', columns } as never);
  const template = build.template(
    [
      build.section([table], {
        page: {
          size: { width: 2800, height: 1200 },
          margins: { top: 20, right: 20, bottom: 20, left: 20 },
        },
      } as never),
    ],
    { fonts: [{ id: 'body', family: 'Noto Sans', source: 'builtin' }] },
  );
  return { template, data: { rows } };
}

export const CASES: Record<string, () => Promise<Case>> = {
  invoice: () => invoice(3),
  'invoice-500': () => invoice(500),
  'table-60': async () => wideTable(),
  // The slice: Latin, Devanagari and Arabic, a table whose header repeats, and page numbers.
  'mixed-scripts': () => readFolder('slice'),
};

// ---- Measuring one case, in a process of its own ----

const WARMUP = 2;

async function measure(name: string, runs: number): Promise<Measured> {
  const make = CASES[name];
  if (!make) throw new Error(`no case ${name}`);
  const { template, data } = await make();
  const options = {
    ...(await allFontOptions()),
    fontCache: createFontCache({ limit: 200_000_000 }),
  };
  const times: number[] = [];
  const stages: Record<string, number[]> = {};
  let hash = '';
  let pages = 0;
  for (let run = 0; run < WARMUP + runs; run++) {
    const hasher = new Bun.CryptoHasher('sha256');
    const start = performance.now();
    const document = await writeDocument((chunk) => void hasher.update(chunk), template, data, {
      ...options,
      clock: () => performance.now(),
    });
    const elapsed = performance.now() - start;
    const digest = hasher.digest('hex');
    if (hash && digest !== hash) throw new Error(`${name}: two runs wrote different files`);
    hash = digest;
    pages = document.report.counts.pages;
    if (run < WARMUP) continue;
    times.push(elapsed);
    for (const [stage, ms] of Object.entries(document.report.timings ?? {})) {
      const own = stages[stage] ?? [];
      own.push(ms);
      stages[stage] = own;
    }
  }
  return {
    ms: median(times),
    stages: Object.fromEntries(Object.entries(stages).map(([stage, ms]) => [stage, median(ms)])),
    // In kilobytes on Linux.
    memoryMb: process.resourceUsage().maxRSS / 1024,
    hash,
    pages,
  };
}

async function inOwnProcess(name: string, runs: number): Promise<Measured> {
  const child = Bun.spawn(
    ['bun', 'run', import.meta.path, '--child', name, '--runs', String(runs)],
    {
      stdout: 'pipe',
      stderr: 'inherit',
    },
  );
  const text = await new Response(child.stdout).text();
  if ((await child.exited) !== 0) throw new Error(`the benchmark of ${name} failed`);
  const line = text.trim().split('\n').at(-1) as string;
  return JSON.parse(line) as Measured;
}

const machineLabel = () => `${cpus()[0]?.model ?? 'unknown'} x${cpus().length}`;

const flag = (name: string) => process.argv.includes(name);
const option = (name: string, fallback: string) => {
  const at = process.argv.indexOf(name);
  return at >= 0 ? (process.argv[at + 1] as string) : fallback;
};

if (import.meta.main) {
  const runs = Number(option('--runs', '9'));
  if (flag('--child')) {
    console.log(JSON.stringify(await measure(option('--child', ''), runs)));
  } else {
    const budgets: BudgetFile = await Bun.file(join(root, 'bench/budgets.json')).json();
    const baselineFile = Bun.file(join(root, 'bench/baseline.json'));
    const baseline: BaselineFile | undefined = (await baselineFile.exists())
      ? await baselineFile.json()
      : undefined;
    const measured: Record<string, Measured> = {};
    for (const name of Object.keys(CASES)) {
      measured[name] = await inOwnProcess(name, runs);
      const m = measured[name] as Measured;
      const stages = Object.entries(m.stages)
        .map(([stage, ms]) => `${stage} ${ms.toFixed(1)}`)
        .join(', ');
      console.log(
        `${name}: ${m.ms.toFixed(1)} ms for ${m.pages} page(s) (${stages}); ${m.memoryMb.toFixed(0)} MB; ${m.hash.slice(0, 12)}`,
      );
    }
    for (const [name, why] of Object.entries(budgets.pending))
      console.log(`pending: ${name}: ${why}`);
    if (flag('--save')) {
      const reason = option('--reason', 'recorded');
      const file: BaselineFile = {
        machine: machineLabel(),
        tolerance: baseline?.tolerance ?? 0.5,
        cases: Object.fromEntries(
          Object.entries(measured).map(([name, m]) => [name, { ...m, reason }]),
        ),
      };
      await Bun.write(join(root, 'bench/baseline.json'), `${JSON.stringify(file, null, 2)}\n`);
      console.log('bench: baseline saved');
    }
    if (flag('--check')) {
      // With `--timing=warn` a time over budget is reported and does not fail the run: runners differ in
      // speed, and what must not change, the output and the memory, still fails it (adr/0060).
      const warn = process.argv.includes('--timing=warn');
      const { broken, slow } = findings(measured, budgets, baseline, machineLabel());
      for (const line of slow) console.error(warn ? `::warning title=bench time::${line}` : line);
      for (const line of broken) console.error(line);
      if (broken.length > 0 || (slow.length > 0 && !warn)) process.exit(1);
      console.log(
        slow.length > 0 ? 'check:bench: over time, warned' : 'check:bench: within budgets',
      );
    }
  }
}
