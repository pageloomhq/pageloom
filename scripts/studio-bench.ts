// The studio's browser benchmark (build item 4.1): opens the built studio in headless Chromium with the
// CPU slowed down, as a stand-in for the device lab, and fails when a stage's p95 is over its budget
// (apps/web/src/rum/budgets.ts). Build first: bun run --cwd apps/web build
// Usage: bun run bench:studio [--runs N] [--throttle RATE]
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { BUDGETS, type Stage } from '../apps/web/src/rum/budgets';
import { chromium } from '../packages/testing/src/browser';

const arg = (name: string, fallback: number) => {
  const at = process.argv.indexOf(`--${name}`);
  return at === -1 ? fallback : Number(process.argv[at + 1]);
};
const RUNS = arg('runs', 5);
const THROTTLE = arg('throttle', 2);
const PAGE_TURNS = 5;

const dist = join(import.meta.dir, '../apps/web/dist');
if (!existsSync(join(dist, 'index.html'))) {
  console.error('Build the studio first: bun run --cwd apps/web build');
  process.exit(1);
}

// The built files, and a stand-in api: no session, and performance samples accepted and dropped.
const server = Bun.serve({
  port: 0,
  hostname: '127.0.0.1',
  async fetch(request) {
    const { pathname } = new URL(request.url);
    if (pathname === '/api/auth/get-session') return Response.json(null);
    if (pathname.startsWith('/v1/')) return Response.json({ accepted: 0 }, { status: 201 });
    if (pathname.split('/').includes('..')) return new Response('not found', { status: 404 });
    const file = Bun.file(join(dist, pathname));
    if (pathname !== '/' && (await file.exists())) return new Response(file);
    return new Response(Bun.file(join(dist, 'index.html')));
  },
});

const p95 = (values: number[]) => {
  const sorted = values.toSorted((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.ceil(sorted.length * 0.95) - 1)] ?? Number.NaN;
};

// Typing needs the api: the studio journeys (`bun run e2e:studio`) report the keystroke times.
const samples: Record<Exclude<Stage, 'editor.keystroke'>, number[]> = {
  'studio.usable': [],
  'preview.first-page': [],
  'preview.page-render': [],
};

const coldFirstPage: number[] = [];

const marks = (stage: keyof typeof samples) =>
  `performance.getEntriesByName('pageloom:${stage}').map((entry) => entry.detail.ms)`;

const browser = await chromium.launch(
  process.env.PW_CHROMIUM ? { executablePath: process.env.PW_CHROMIUM } : {},
);
try {
  for (let run = 0; run < RUNS; run += 1) {
    // A new context each run: a first visit, with nothing cached.
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const page = await context.newPage();
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(String(error)));
    const cdp = await context.newCDPSession(page);
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: THROTTLE });
    // The usual way in: the studio opens, warms the engine while idle, then the user opens an editor.
    await page.goto(server.url.href);
    await page.waitForFunction(
      () => document.documentElement.dataset.engineReady === 'true',
      null,
      {
        timeout: 30_000,
      },
    );
    // No api here, so the studio lands on signing in; open the editor with a client-side navigation.
    await page.evaluate(() => {
      history.pushState(history.state, '', '/preview');
      dispatchEvent(new PopStateEvent('popstate', { state: history.state }));
    });
    await page.waitForFunction(
      () => document.documentElement.dataset.previewReady === 'true',
      null,
      {
        timeout: 30_000,
      },
    );
    if (errors.length > 0) throw new Error(`the studio failed: ${errors.join('; ')}`);
    for (let turn = 1; turn <= PAGE_TURNS; turn += 1) {
      await page.getByRole('button', { name: 'Next page' }).click();
      await page.waitForFunction(
        (count) => performance.getEntriesByName('pageloom:preview.page-render').length > count,
        turn,
      );
    }
    for (const stage of Object.keys(samples) as (keyof typeof samples)[]) {
      samples[stage].push(...((await page.evaluate(marks(stage))) as number[]));
    }
    await context.close();
    // An editor's address opened directly: the engine starts cold. Reported, not yet a gate: the page
    // waits for the whole layout until the engine lays out the visible page first (4.3).
    const coldContext = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const cold = await coldContext.newPage();
    await (await coldContext.newCDPSession(cold)).send('Emulation.setCPUThrottlingRate', {
      rate: THROTTLE,
    });
    await cold.goto(`${server.url}preview`);
    await cold.waitForFunction(
      () => document.documentElement.dataset.previewReady === 'true',
      null,
      {
        timeout: 30_000,
      },
    );
    coldFirstPage.push(...((await cold.evaluate(marks('preview.first-page'))) as number[]));
    await coldContext.close();
  }
} finally {
  await browser.close();
  server.stop(true);
}

let failed = false;
console.log(`studio bench: ${RUNS} first visits, CPU ${THROTTLE}x slower`);
for (const stage of Object.keys(samples) as (keyof typeof samples)[]) {
  const value = p95(samples[stage]);
  const over = !(value <= BUDGETS[stage]);
  failed ||= over;
  console.log(
    `${over ? 'OVER' : 'ok  '} ${stage.padEnd(20)} p95 ${value.toFixed(0).padStart(5)} ms / ${BUDGETS[stage]} ms  (${samples[stage].length} samples)`,
  );
}
console.log(
  `info preview.first-page, opened directly (cold engine) p95 ${p95(coldFirstPage).toFixed(0)} ms`,
);
if (failed) {
  console.error(
    'The studio is over a browser budget (docs/design/editor.md, "Browser performance").',
  );
  process.exit(1);
}
