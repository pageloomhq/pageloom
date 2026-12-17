// Build item 3.3's check: a 10,000-record job within budget (adr/0136). Renders 10,000 one-page
// invoices into a zip on one render thread, as one worker job does, and checks time and memory.
// Times depend on the machine, so with --timing=warn a slow run is a warning (as check:bench);
// memory over budget always fails.
//   bun run --cwd apps/worker bulk-budget [--records=N] [--timing=warn]
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { build } from '@pageloom/core';
import { renderBulk } from '../src/bulk';

const BUDGET = { records: 10_000, maxMs: 300_000, maxRssMb: 600 };

const arg = (name: string) => process.argv.find((a) => a.startsWith(`--${name}=`))?.split('=')[1];
const records = Number(arg('records') ?? BUDGET.records);
const warnOnly = arg('timing') === 'warn';

const template = build.template(
  [
    build.section([
      build.heading(1, [build.text('Invoice '), build.field('number')]),
      build.paragraph([build.text('Billed to '), build.field('customer')]),
      build.paragraph('Thank you for your order.'),
    ]),
  ],
  { fonts: [{ id: 'body', family: 'Noto Sans', source: 'builtin' }] },
);
const data = Array.from({ length: records }, (_, i) => ({
  number: `INV-${String(i + 1).padStart(5, '0')}`,
  customer: `Customer ${i + 1}`,
}));

const dir = await mkdtemp(join(tmpdir(), 'bulk-budget-'));
let peak = process.memoryUsage().rss;
const start = performance.now();
try {
  const result = await renderBulk(join(dir, 'out.zip'), {
    template,
    profile: '2',
    now: new Date('2026-01-01T00:00:00Z'),
    records: data,
    output: 'zip',
    nameField: 'number',
    maxPages: 10,
    onProgress: () => {
      peak = Math.max(peak, process.memoryUsage().rss);
    },
  });
  const ms = Math.round(performance.now() - start);
  const rssMb = Math.round(peak / 1e6);
  // Scaled when fewer records are asked for, so a quick local run checks the same rate.
  const maxMs = (BUDGET.maxMs * records) / BUDGET.records;
  console.log(
    `bulk-budget: ${records} records, ${result.pages} pages, ${(result.bytes / 1e6).toFixed(1)} MB zip in ${ms} ms (budget ${maxMs}), peak RSS ${rssMb} MB (budget ${BUDGET.maxRssMb})`,
  );
  let failed = false;
  if (rssMb > BUDGET.maxRssMb) {
    console.error(`bulk-budget: memory ${rssMb} MB is over ${BUDGET.maxRssMb} MB`);
    failed = true;
  }
  if (ms > maxMs) {
    if (warnOnly) console.log(`::warning::bulk-budget: ${ms} ms is over ${maxMs} ms`);
    else {
      console.error(`bulk-budget: ${ms} ms is over ${maxMs} ms`);
      failed = true;
    }
  }
  if (failed) process.exitCode = 1;
} finally {
  await rm(dir, { recursive: true, force: true });
}
