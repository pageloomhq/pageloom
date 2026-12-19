// The studio's end-to-end journeys (build item 4.2): the built studio in Chromium against the real api
// and PostgreSQL, through one origin as in production. Needs the migrations applied, the app role, and
// a build: bun run --cwd apps/web build
// Usage: DATABASE_URL=postgres://pageloom_app:...@localhost:5432/pageloom bun run e2e:studio
import { existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Page } from '../packages/testing/src/browser';
import { chromium } from '../packages/testing/src/browser';

const root = join(import.meta.dir, '..');
const dist = join(root, 'apps/web/dist');
if (!existsSync(join(dist, 'index.html'))) {
  console.error('Build the studio first: bun run --cwd apps/web build');
  process.exit(1);
}
const databaseUrl = process.env.DATABASE_URL;
if (!databaseUrl) {
  console.error('Set DATABASE_URL to the app role connection.');
  process.exit(1);
}

const port = (base: number) => base + Math.floor(Math.random() * 10_000);
const apiPort = port(41_000);
const webPort = port(51_000);
const origin = `http://127.0.0.1:${webPort}`;

// The api, as it runs live: its own process, Better Auth's address being the studio's.
const api = Bun.spawn(['bun', 'src/main.ts'], {
  cwd: join(root, 'apps/api'),
  env: {
    ...process.env,
    DATABASE_URL: databaseUrl,
    PORT: String(apiPort),
    BETTER_AUTH_URL: origin,
    BETTER_AUTH_SECRET: 'e2e-secret-e2e-secret-e2e-secret-e2e-secret',
    ENCRYPTION_KEY: Buffer.alloc(32, 9).toString('base64'),
    STORAGE_DIR: join(tmpdir(), 'pageloom-e2e-storage'),
    STORAGE_SECRET: 'e2e-storage-secret-e2e-storage-secret',
    RATE_LIMIT_PER_MINUTE: '100000',
    STARTING_CREDITS: '100',
    LOG_LEVEL: 'warn',
  },
  stdout: 'ignore',
  stderr: 'inherit',
});

// The studio's files, and the api behind the same origin (as Vite's proxy does in development).
const web = Bun.serve({
  port: webPort,
  hostname: '127.0.0.1',
  async fetch(request) {
    const url = new URL(request.url);
    if (url.pathname.startsWith('/v1/') || url.pathname.startsWith('/api/auth/')) {
      const target = new URL(url.pathname + url.search, `http://127.0.0.1:${apiPort}`);
      const headers = new Headers(request.headers);
      headers.set('x-forwarded-for', '127.0.0.1');
      return fetch(target, {
        method: request.method,
        headers,
        body: request.body,
        redirect: 'manual',
      });
    }
    if (url.pathname.split('/').includes('..')) return new Response('not found', { status: 404 });
    const file = Bun.file(join(dist, url.pathname));
    if (url.pathname !== '/' && (await file.exists())) return new Response(file);
    return new Response(Bun.file(join(dist, 'index.html')));
  },
});

async function apiReady() {
  for (let i = 0; i < 100; i += 1) {
    const ok = await fetch(`http://127.0.0.1:${apiPort}/ready`).then(
      (r) => r.ok,
      () => false,
    );
    if (ok) return;
    await Bun.sleep(100);
  }
  throw new Error('the api did not start');
}

const results: { name: string; ok: boolean; error?: string | undefined }[] = [];
async function journey(name: string, page: Page, steps: () => Promise<void>) {
  try {
    await steps();
    results.push({ name, ok: true });
  } catch (error) {
    results.push({ name, ok: false, error: String((error as Error).message).split('\n')[0] });
    await page
      .screenshot({ path: join(tmpdir(), `studio-e2e-${results.length}.png`) })
      .catch(() => {});
  }
}

async function expectVisible(page: Page, text: string | RegExp) {
  await page.getByText(text).first().waitFor({ state: 'visible', timeout: 10_000 });
}

const browser = await chromium.launch(
  process.env.PW_CHROMIUM ? { executablePath: process.env.PW_CHROMIUM } : {},
);
try {
  await apiReady();
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  await context.grantPermissions(['clipboard-read', 'clipboard-write'], { origin });
  const page = await context.newPage();
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(String(error)));
  const email = `e2e-${Date.now()}@example.com`;

  await journey('a new person signs up and lands in their workspace', page, async () => {
    await page.goto(origin);
    await page.waitForURL('**/sign-in');
    await page.getByRole('link', { name: 'Create an account' }).click();
    await page.getByLabel('Name', { exact: true }).fill('Ann Example');
    await page.getByLabel('Email', { exact: true }).fill(email);
    await page.getByLabel('Password', { exact: true }).fill('correct horse battery staple');
    await page.getByRole('button', { name: 'Create account' }).click();
    await page.waitForURL('**/w/*/templates');
    await expectVisible(page, 'No templates yet');
  });

  await journey(
    'creates a template in a folder with tags, publishes and deploys it',
    page,
    async () => {
      await page.getByRole('button', { name: 'New template' }).click();
      await page.getByLabel('Name', { exact: true }).fill('Invoice');
      await page.getByLabel('Folder', { exact: true }).fill('Finance / Invoices');
      await page.getByLabel('Tags', { exact: true }).fill('Billing, EU');
      await page.getByRole('button', { name: 'Create' }).click();
      await page.waitForURL('**/templates/*');
      await expectVisible(page, 'Nothing published yet');
      await page.getByRole('button', { name: 'Publish draft' }).click();
      await expectVisible(page, 'Published version 1.');
      await page.getByRole('button', { name: 'Deploy to staging' }).click();
      await page.getByRole('button', { name: 'Deploy to production' }).click();
      await expectVisible(page, 'Deployed production version 1');
      await page.getByRole('button', { name: 'Publish draft' }).click();
      await expectVisible(page, 'Published version 2.');
      await page.locator('#deploy-production').selectOption('2');
      await page.getByRole('button', { name: 'Deploy to production' }).click();
      await expectVisible(page, 'Deployed production version 2');
      await page.getByRole('button', { name: 'Roll back' }).last().click();
      await expectVisible(page, 'Rolled back production to version 1');
    },
  );

  await journey('finds templates by folder, tag and name, and renames one', page, async () => {
    await page.getByRole('link', { name: 'Templates' }).first().click();
    await page.getByRole('button', { name: 'New template' }).click();
    await page.getByLabel('Name', { exact: true }).fill('Offer letter');
    await page.getByLabel('Folder', { exact: true }).fill('HR');
    await page.getByRole('button', { name: 'Create' }).click();
    await page.waitForURL('**/templates/*');
    await page.getByRole('link', { name: 'Templates' }).first().click();
    const rows = page.locator('tbody tr');
    await rows.nth(1).waitFor();
    await page.getByRole('button', { name: 'Invoices' }).click();
    await page.waitForURL(/folder=Finance%2FInvoices/);
    await rows.filter({ hasText: 'Offer letter' }).waitFor({ state: 'detached' });
    await page.getByRole('button', { name: 'All templates' }).click();
    await page.getByRole('button', { name: 'billing' }).click();
    await rows.filter({ hasText: 'Offer letter' }).waitFor({ state: 'detached' });
    await page.getByRole('button', { name: 'billing' }).click();
    await page.getByLabel('Search templates by name').fill('offer');
    await rows.filter({ hasText: 'Invoice' }).waitFor({ state: 'detached' });
    await page.getByRole('button', { name: 'Rename or move Offer letter' }).click();
    await page.getByLabel('Name', { exact: true }).fill('Offer letter 2027');
    await page.getByRole('button', { name: 'Save' }).click();
    await expectVisible(page, 'Offer letter 2027');
  });

  await journey('makes a test key, sees its secret once, and revokes it', page, async () => {
    await page.getByRole('link', { name: 'API keys' }).click();
    await page.getByRole('button', { name: 'New key' }).click();
    await page.getByLabel('Name', { exact: true }).fill('Billing server');
    await page.getByRole('checkbox', { name: /^templates/ }).click();
    await page.getByRole('button', { name: 'Create key' }).click();
    const secret = await page.getByRole('textbox', { name: 'New API key' }).inputValue();
    if (!secret.startsWith('sk_test_')) throw new Error(`unexpected key ${secret.slice(0, 8)}`);
    await page.getByRole('button', { name: 'Done' }).click();
    await expectVisible(page, 'read, generate, templates');
    await page.getByRole('button', { name: 'Revoke Billing server' }).click();
    await page.getByRole('button', { name: 'Revoke key' }).click();
    await expectVisible(page, 'revoked');
  });

  await journey('reads usage and the audit log, and checks the chain', page, async () => {
    await page.getByRole('link', { name: 'Usage' }).click();
    await expectVisible(page, 'Credits left');
    await page.getByRole('link', { name: 'Audit log' }).click();
    await expectVisible(page, 'template.published');
    await expectVisible(page, 'template.updated');
    await expectVisible(page, 'api_key.revoked');
    await page.getByRole('button', { name: 'Check the chain' }).click();
    await expectVisible(page, /events are intact/);
  });

  await journey('signs out and back in', page, async () => {
    await page.getByRole('button', { name: /^Account:/ }).click();
    await page.getByRole('menuitem', { name: 'Sign out' }).click();
    await page.waitForURL('**/sign-in');
    await page.goto(`${origin}/`);
    await page.waitForURL('**/sign-in');
    await page.getByLabel('Email', { exact: true }).fill(email);
    await page.getByLabel('Password', { exact: true }).fill('wrong password here');
    await page.getByRole('button', { name: 'Sign in' }).click();
    await page.getByRole('alert').waitFor();
    await page.getByLabel('Password', { exact: true }).fill('correct horse battery staple');
    await page.getByRole('button', { name: 'Sign in' }).click();
    await page.waitForURL('**/w/*/templates');
    await expectVisible(page, 'Offer letter 2027');
  });

  if (errors.length > 0)
    results.push({ name: 'no errors in the page', ok: false, error: errors.join('; ') });
  await context.close();
} finally {
  await browser.close();
  web.stop(true);
  api.kill();
}

for (const result of results) {
  console.log(
    `${result.ok ? 'ok  ' : 'FAIL'} ${result.name}${result.error ? `: ${result.error}` : ''}`,
  );
}
if (results.some((result) => !result.ok)) {
  console.error(`Screenshots of failures are in ${tmpdir()}/studio-e2e-*.png`);
  process.exit(1);
}
