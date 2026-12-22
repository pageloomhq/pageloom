// Load test (build item 3.14, adr/0150): drives a running api over HTTP and checks that it holds
// under concurrency, with no 5xx answer and every credit taken exactly once.
//
//   NODE_ENV=production RATE_LIMIT_PER_MINUTE=1000000 AUTH_RATE_LIMIT_PER_MINUTE=1000000 BETTER_AUTH_URL=http://localhost:3000 bun src/main.ts
//   LOAD_BASE_URL=http://localhost:3000 DATABASE_URL=postgres://pageloom:...@localhost/pageloom \
//     bun scripts/load-test.ts [--scale 1]
//
// DATABASE_URL is the owner role: the script grants the workspace its credits.
import { parseArgs } from 'node:util';
import { build } from '@pageloom/core';
import { SQL } from 'bun';

const { values } = parseArgs({ options: { scale: { type: 'string', default: '1' } } });
const scale = Number(values.scale);
const base = process.env.LOAD_BASE_URL ?? 'http://localhost:3000';
const database = process.env.DATABASE_URL;
if (!database) throw new Error('DATABASE_URL (owner role) is required');

let cookie = '';
const call = (path: string, init: { body?: unknown; headers?: Record<string, string> } = {}) =>
  fetch(`${base}${path}`, {
    method: init.body === undefined ? 'GET' : 'POST',
    headers: {
      origin: base,
      cookie,
      ...(init.body !== undefined && { 'content-type': 'application/json' }),
      ...init.headers,
    },
    ...(init.body !== undefined && { body: JSON.stringify(init.body) }),
  });

async function ok(response: Response): Promise<any> {
  if (!response.ok) throw new Error(`${response.status} ${await response.text()}`);
  return response.json();
}

// A workspace with enough credits.
const email = `load-${Date.now()}@example.com`;
const signed = await call('/api/auth/sign-up/email', {
  body: { name: 'Load', email, password: 'correct horse battery staple' },
});
if (!signed.ok) throw new Error(`sign-up ${signed.status} ${await signed.text()}`);
cookie = signed.headers
  .getSetCookie()
  .map((c) => c.split(';')[0])
  .join('; ');
const [workspace] = await ok(await call('/v1/workspaces'));
const ws = `/v1/workspaces/${workspace.id}`;
const sql = new SQL(database, { max: 1 });
await sql.begin(async (tx) => {
  await tx`select set_config('app.tenant_id', ${workspace.id}, true)`;
  await tx`insert into credit_ledger (id, tenant_id, amount, kind, source, note)
    values (${Bun.randomUUIDv7()}, ${workspace.id}, 1000000, 'grant', ${`load:${Date.now()}`}, 'load test')`;
  await tx`update workspace_settings set plan = 'enterprise'`;
});
await sql.close();
const balance = async (): Promise<number> => (await ok(await call(`${ws}/credits`))).balance;

const fonts = { fonts: [{ id: 'body', family: 'Noto Sans', source: 'builtin' as const }] };
async function publish(name: string, template: unknown): Promise<string> {
  const made = await ok(await call(`${ws}/templates`, { body: { name, template } }));
  await ok(await call(`${ws}/templates/${made.id}/publish`, { body: {} }));
  return made.id;
}
const invoice = await publish(
  'Invoice',
  build.template(
    [
      build.section([
        build.heading(1, [build.text('Invoice '), build.field('number')]),
        build.paragraph([build.text('Customer: '), build.field('customer')]),
      ]),
    ],
    fonts,
  ),
);
const report = await publish(
  'Report',
  build.template(
    [
      build.section([
        build.heading(1, [build.text('Report')]),
        build.block({
          t: 'repeat',
          binding: 'rows',
          children: [build.paragraph([build.field('text')])],
        } as never),
      ]),
    ],
    fonts,
  ),
);
const rows = Array.from({ length: 400 }, (_, i) => ({
  text: `Row ${i}: the quick brown fox jumps over the lazy dog, again and again and again.`,
}));

interface Result {
  name: string;
  requests: number;
  concurrency: number;
  seconds: number;
  statuses: Record<number, number>;
  latencies: number[];
  pages: number;
}
const results: Result[] = [];

async function run(
  name: string,
  requests: number,
  concurrency: number,
  one: (i: number) => Promise<{ status: number; pages: number }>,
): Promise<Result> {
  const latencies: number[] = [];
  const statuses: Record<number, number> = {};
  let pages = 0;
  let next = 0;
  const started = performance.now();
  await Promise.all(
    Array.from({ length: concurrency }, async () => {
      for (let i = next++; i < requests; i = next++) {
        const t = performance.now();
        const answer = await one(i).catch(() => ({ status: 0, pages: 0 }));
        latencies.push(performance.now() - t);
        statuses[answer.status] = (statuses[answer.status] ?? 0) + 1;
        pages += answer.pages;
      }
    }),
  );
  const result = {
    name,
    requests,
    concurrency,
    seconds: (performance.now() - started) / 1000,
    statuses,
    latencies,
    pages,
  };
  results.push(result);
  return result;
}

const pdf = async (response: Response) => {
  const bytes = await response.arrayBuffer();
  return {
    status: response.status,
    pages:
      response.ok && bytes.byteLength > 0 ? Number(response.headers.get('x-pageloom-pages')) : 0,
  };
};

// 1. One-page PDFs, then the same requests again under their Idempotency-Keys: free replays.
const n1 = Math.round(400 * scale);
const before1 = await balance();
const one = (i: number) =>
  call(`${ws}/templates/${invoice}/generate`, {
    body: { version: 1, data: { number: String(i), customer: 'Ann' } },
    headers: { 'idempotency-key': `inv-${i}` },
  });
await run('generate 1 page', n1, 16, async (i) => pdf(await one(i)));
await run('generate replays (free)', Math.round(n1 / 4), 16, async (i) => pdf(await one(i)));
await Bun.sleep(1000);
const charged1 = before1 - (await balance());
const keys = { size: n1 };

// 2. Larger PDFs.
const n2 = Math.round(40 * scale);
const before2 = await balance();
const big = await run('generate report (400 rows)', n2, 8, async () =>
  pdf(await call(`${ws}/templates/${report}/generate`, { body: { version: 1, data: { rows } } })),
);
await Bun.sleep(1000);
const charged2 = before2 - (await balance());

// 3. Free dry runs with layout.
await run('validate with layout', Math.round(400 * scale), 32, async (i) => {
  const response = await call(`${ws}/templates/${invoice}/validate`, {
    body: { version: 1, data: { number: String(i), customer: 'Ann' }, layout: true },
  });
  await response.arrayBuffer();
  return { status: response.status, pages: 0 };
});

// 4. HTML to PDF.
await run('html/render', Math.round(200 * scale), 16, async (i) =>
  pdf(
    await call(`${ws}/html/render`, {
      body: {
        document: { html: '<h1>{{title}}</h1><p>{{body}}</p>', css: 'h1 { color: #1d4ed8 }' },
        data: { title: `Letter ${i}`, body: 'Hello. '.repeat(200) },
      },
    }),
  ),
);

// 5. One bulk job.
const records = Math.round(1000 * scale);
const before5 = await balance();
const jobStarted = performance.now();
const job = await ok(
  await call(`${ws}/jobs`, {
    body: {
      templateId: invoice,
      version: 1,
      output: 'zip',
      records: Array.from({ length: records }, (_, i) => ({ number: String(i), customer: 'Bo' })),
    },
  }),
);
let finished = job;
while (finished.status === 'queued' || finished.status === 'running') {
  await Bun.sleep(500);
  finished = await ok(await call(`${ws}/jobs/${job.id}`));
}
const jobSeconds = (performance.now() - jobStarted) / 1000;
const charged5 = before5 - (await balance());

// Report.
const at = (sorted: number[], p: number) =>
  sorted[Math.min(sorted.length - 1, Math.floor((p / 100) * sorted.length))] ?? 0;
const lines = [
  '| Scenario | Requests | Concurrency | Req/s | p50 ms | p95 ms | p99 ms | Statuses |',
  '|---|---|---|---|---|---|---|---|',
];
for (const r of results) {
  const sorted = [...r.latencies].sort((a, b) => a - b);
  lines.push(
    `| ${r.name} | ${r.requests} | ${r.concurrency} | ${(r.requests / r.seconds).toFixed(1)} | ${at(sorted, 50).toFixed(0)} | ${at(sorted, 95).toFixed(0)} | ${at(sorted, 99).toFixed(0)} | ${Object.entries(
      r.statuses,
    )
      .map(([s, c]) => `${s}×${c}`)
      .join(' ')} |`,
  );
}
lines.push(
  '',
  `Job: ${records} records, ${finished.status}, ${jobSeconds.toFixed(1)} s (${(records / jobSeconds).toFixed(0)} records/s).`,
);

const failures: string[] = [];
for (const r of results) {
  const bad = Object.entries(r.statuses).filter(([s]) => !s.startsWith('2'));
  if (bad.length > 0) failures.push(`${r.name}: ${bad.map(([s, c]) => `${s}×${c}`).join(' ')}`);
}
if (charged1 !== keys.size) failures.push(`1-page: charged ${charged1}, expected ${keys.size}`);
if (charged2 !== big.pages) failures.push(`report: charged ${charged2}, expected ${big.pages}`);
if (finished.status !== 'succeeded') failures.push(`job ${finished.status}`);
if (charged5 !== finished.pages)
  failures.push(`job: charged ${charged5}, expected ${finished.pages}`);
lines.push(
  `Credits: 1-page ${charged1} for ${keys.size} keys; report ${charged2} for ${big.pages} pages; job ${charged5} for ${finished.pages} pages.`,
  failures.length === 0 ? 'Result: passed.' : `Result: FAILED\n- ${failures.join('\n- ')}`,
);
console.log(lines.join('\n'));
process.exit(failures.length === 0 ? 0 : 1);
