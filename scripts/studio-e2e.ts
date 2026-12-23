// The studio's end-to-end journeys (build item 4.2): the built studio in Chromium against the real api
// and PostgreSQL, through one origin as in production. Needs the migrations applied, the app role, and
// a build: bun run --cwd apps/web build
// Usage: DATABASE_URL=postgres://pageloom_app:...@localhost:5432/pageloom bun run e2e:studio
import { existsSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { SQL } from 'bun';
import { build } from '../packages/core/src';
import type { Page } from '../packages/testing/src/browser';
import { chromium } from '../packages/testing/src/browser';

const root = join(import.meta.dir, '..');
const dist = join(root, 'apps/web/dist');
if (!existsSync(join(dist, 'index.html'))) {
  console.error('Build the studio first: bun run --cwd apps/web build');
  process.exit(1);
}
// axe-core comes with the approved @storybook/addon-a11y (packages/ui); the journeys use that copy.
const axePath = createRequire(
  createRequire(join(import.meta.dir, '../packages/ui/package.json')).resolve(
    '@storybook/addon-a11y/package.json',
  ),
).resolve('axe-core/axe.min.js');
const databaseUrl = process.env.DATABASE_URL;
if (!databaseUrl) {
  console.error('Set DATABASE_URL to the app role connection.');
  process.exit(1);
}

/** A port the OS says is free now; random ports collided with outgoing connections' ephemeral ports. */
function freePort(): number {
  const probe = Bun.serve({ port: 0, hostname: '127.0.0.1', fetch: () => new Response() });
  const free = probe.port as number;
  probe.stop(true);
  return free;
}
const apiPort = freePort();
const webPort = freePort();
const origin = `http://127.0.0.1:${webPort}`;

// Stands in for the Google Fonts Developer API and its file host (build item 4.8).
const fontFile = (name: string) => readFileSync(join(root, 'assets/fonts', name));
const fontPort = freePort();
const fontLibrary = Bun.serve({
  port: fontPort,
  hostname: '127.0.0.1',
  fetch(request): Response {
    const url = new URL(request.url);
    const base = `http://127.0.0.1:${fontPort}`;
    if (url.pathname === '/webfonts') {
      return Response.json({
        items: [
          {
            family: 'Test Serif',
            category: 'serif',
            subsets: ['latin'],
            variants: ['regular', 'italic', '700'],
            files: {
              regular: `${base}/NotoSans-Regular.ttf`,
              italic: `${base}/NotoSans-Italic.ttf`,
              '700': `${base}/NotoSans-Bold.ttf`,
            },
            // Google's menu files hold only the name's letters; any small font does here.
            menu: `${base}/NotoSansHebrew-Regular.ttf`,
          },
          {
            family: 'Test Hebrew',
            category: 'sans-serif',
            subsets: ['hebrew'],
            variants: ['regular'],
            files: { regular: `${base}/NotoSansHebrew-Regular.ttf` },
          },
        ],
      });
    }
    // A website's picture, for pasting its link (build item 4.10).
    if (url.pathname === '/pictures/photo.jpg') {
      return new Response(readFileSync(join(root, 'tests/golden/image-blocks/assets/photo.jpg')));
    }
    try {
      return new Response(fontFile(url.pathname.slice(1).replace(/[^\w.-]/g, '')));
    } catch {
      return new Response('missing', { status: 404 });
    }
  },
});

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
    AUTH_RATE_LIMIT_PER_MINUTE: '100000',
    STARTING_CREDITS: '100',
    LOG_LEVEL: 'warn',
    GOOGLE_FONTS_API_KEY: 'e2e-fonts-key',
    GOOGLE_FONTS_API_URL: `http://127.0.0.1:${fontPort}/webfonts`,
    GOOGLE_FONTS_FILE_HOSTS: `127.0.0.1:${fontPort}`,
    ASSET_ALLOW_PRIVATE: 'true',
    // Mock payments return to the studio (adr/0167).
    STUDIO_URL: origin,
  },
  stdout: 'ignore',
  stderr: 'inherit',
});

// The studio's files, and the api behind the same origin (as Vite's proxy does in development).
type Relay = { upstream: WebSocket; queue: (string | Buffer)[] };
const web = Bun.serve<Relay, never>({
  port: webPort,
  hostname: '127.0.0.1',
  // Live editing sockets (adr/0196) pass on to the api like the requests do.
  websocket: {
    open(ws) {
      const { upstream, queue } = ws.data;
      upstream.onmessage = (event) => ws.send(event.data as string);
      upstream.onclose = () => ws.close();
      upstream.onopen = () => {
        for (const frame of queue.splice(0)) upstream.send(frame as string);
      };
    },
    message(ws, frame) {
      if (ws.data.upstream.readyState === WebSocket.OPEN) ws.data.upstream.send(frame as string);
      else ws.data.queue.push(frame);
    },
    close(ws) {
      ws.data.upstream.close();
    },
  },
  async fetch(request, server) {
    const url = new URL(request.url);
    if (url.pathname.startsWith('/v1/') && request.headers.get('upgrade') === 'websocket') {
      const upstream = new WebSocket(`ws://127.0.0.1:${apiPort}${url.pathname}${url.search}`, {
        headers: {
          cookie: request.headers.get('cookie') ?? '',
          origin: request.headers.get('origin') ?? origin,
          host: request.headers.get('host') ?? '',
        },
      } as never);
      if (server.upgrade(request, { data: { upstream, queue: [] } })) return undefined;
      upstream.close();
      return new Response('upgrade failed', { status: 400 });
    }
    if (
      url.pathname.startsWith('/v1/') ||
      url.pathname.startsWith('/api/auth/') ||
      url.pathname.startsWith('/docs')
    ) {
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
/**
 * STUDIO_JOURNEYS=text runs only the journeys whose names contain it (after signing up), for local
 * runs; `a|b` runs those that contain either, such as one that makes a template and one that uses it.
 */
const only = process.env.STUDIO_JOURNEYS?.split('|');

/** Waits until what is fading or moving in has arrived: half faded text has half the contrast. */
const settled = (page: Page) =>
  page.evaluate(async () => {
    const running = document
      .getAnimations()
      .filter((animation) => animation.effect?.getTiming().iterations !== Infinity);
    await Promise.allSettled(running.map((animation) => animation.finished));
  });

/** Runs axe (WCAG 2.1 A and AA) on one part of the page; throws with the rules it breaks. */
async function axeOn(page: Page, selector: string, what: string) {
  await settled(page);
  await page.addScriptTag({ path: axePath });
  const violations = await page.evaluate(async (selector) => {
    const axe = (
      window as unknown as {
        axe: {
          run: (
            c: unknown,
            o: unknown,
          ) => Promise<{ violations: { id: string; nodes: { target: string[] }[] }[] }>;
        };
      }
    ).axe;
    const result = await axe.run(
      { include: [[selector]] },
      { runOnly: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'] },
    );
    return result.violations.map(
      (v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`,
    );
  }, selector);
  if (violations.length > 0) throw new Error(`axe (${what}): ${violations.join('; ')}`);
}

async function journey(name: string, page: Page, steps: () => Promise<void>) {
  const picked = only?.some((part) => name.includes(part)) ?? true;
  if (!picked && !name.startsWith('a new person signs up')) return;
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

/** The block types of a template's saved draft, in order. */
function draftKinds(page: Page, workspaceId: string, templateId: string): Promise<string[]> {
  return page.evaluate(
    async ([w, t]) => {
      const response = await fetch(`/v1/workspaces/${w}/templates/${t}`);
      const body = (await response.json()) as { draft: { sections: { body: { t: string }[] }[] } };
      return body.draft.sections[0]?.body.map((block) => block.t) ?? [];
    },
    [workspaceId, templateId] as const,
  );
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
  page.on('console', (message) => {
    if (message.type() === 'error' && !/Failed to load resource/.test(message.text())) {
      errors.push(message.text().split('\n')[0] ?? '');
    }
  });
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
    // The first-run checklist (6.4): every step to do; hiding it lasts.
    const onboarding = page.getByTestId('onboarding');
    await onboarding.getByText('5 steps left, about ten minutes in all.').waitFor();
    await onboarding.getByRole('button', { name: 'Hide the checklist' }).click();
    await onboarding.waitFor({ state: 'detached' });
    await page.reload();
    await expectVisible(page, 'No templates yet');
    await page.waitForLoadState('networkidle');
    if (await page.getByTestId('onboarding').count()) throw new Error('the checklist came back');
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
      const first = page.getByRole('dialog', { name: 'Publish version 1' });
      await first.getByText(/Nothing is published yet/).waitFor();
      await first.getByTestId('set-summary').first().waitFor();
      await first.getByRole('button', { name: 'Publish version 1' }).click();
      await expectVisible(page, 'Published version 1.');
      await page.getByRole('button', { name: 'Deploy to staging' }).click();
      await page.getByRole('button', { name: 'Deploy to production' }).click();
      await expectVisible(page, 'Deployed production version 1');
      await page.getByRole('button', { name: 'Publish draft' }).click();
      const second = page.getByRole('dialog', { name: 'Publish version 2' });
      await second.getByText('Compared with version 1: no changes in 1 data set.').waitFor();
      await second.getByRole('button', { name: 'Publish version 2' }).click();
      await expectVisible(page, 'Published version 2.');
      await page.locator('#deploy-production').selectOption('2');
      await page.getByRole('button', { name: 'Deploy to production' }).click();
      await expectVisible(page, 'Deployed production version 2');
      await page.getByRole('button', { name: 'Roll back' }).last().click();
      await expectVisible(page, 'Rolled back production to version 1');
    },
  );

  await journey(
    'designs a template: modes keep it, page setup, blocks, undo, autosave',
    page,
    async () => {
      await page.getByRole('link', { name: 'Open editor' }).click();
      await page.waitForURL('**/edit');
      await page.waitForFunction(() => document.documentElement.dataset.editorReady === 'true');
      // The rulers are out of the way until View brings them.
      const ruler = page.getByTestId('ruler-horizontal');
      const toggleRulers = async () => {
        await page.getByRole('menuitem', { name: 'View' }).click();
        await page.getByRole('menuitemcheckbox', { name: 'Rulers' }).click();
      };
      await page.locator('[data-page="0"]').waitFor();
      if (await ruler.isVisible()) throw new Error('rulers in document mode');
      await toggleRulers();
      await ruler.waitFor();
      await toggleRulers();
      await ruler.waitFor({ state: 'detached' });
      const [, workspaceId, templateId] =
        new URL(page.url()).pathname.match(/^\/w\/([^/]+)\/templates\/([^/]+)\/edit$/) ?? [];
      const draft = () =>
        page.evaluate(
          async ([w, t]) => {
            const response = await fetch(`/v1/workspaces/${w}/templates/${t}`);
            const body = (await response.json()) as { draft: unknown; draftRevision: number };
            return { json: JSON.stringify(body.draft), revision: body.draftRevision };
          },
          [workspaceId, templateId],
        );
      const saved = () =>
        page.getByText('Saved', { exact: true }).waitFor({ state: 'visible', timeout: 10_000 });
      const before = await draft();

      // Switching mode is a view: the template and its revision stay as they were.
      await page.getByRole('radio', { name: 'Design' }).click();
      await page.getByRole('radio', { name: 'Document' }).click();
      await page.getByRole('radio', { name: 'Design' }).click();
      await page.waitForTimeout(1500);
      const after = await draft();
      if (after.json !== before.json || after.revision !== before.revision) {
        throw new Error('switching mode changed the template');
      }
      await page.getByRole('radio', { name: 'Document' }).click();

      // Page setup: landscape, then a margin, then undo the margin.
      await page.getByRole('tab', { name: 'Page' }).click();
      await page.getByLabel('Orientation').selectOption('landscape');
      const first = page.locator('[data-page="0"]');
      await page.waitForFunction(() => {
        const box = document.querySelector('[data-page="0"]')?.getBoundingClientRect();
        return box !== undefined && box.width > box.height;
      });
      await page.getByLabel('Top', { exact: true }).fill('40');
      await page.getByLabel('Top', { exact: true }).press('Enter');
      await page.getByRole('button', { name: 'Undo' }).click();
      if ((await page.getByLabel('Top', { exact: true }).inputValue()) === '40') {
        throw new Error('undo kept the margin');
      }
      await saved();

      // The menus: a block from Insert, taken back from Edit; the left panel hides and comes back.
      await page.getByRole('menuitem', { name: 'Insert' }).click();
      await page.getByRole('menuitem', { name: 'QR code' }).click();
      await page.locator('[data-selected]').first().waitFor();
      await page.getByRole('menuitem', { name: 'Edit' }).click();
      await page.getByRole('menuitem', { name: 'Undo' }).click();
      await page.locator('[data-selected]').first().waitFor({ state: 'detached' });
      await page.getByRole('button', { name: 'Hide the panel' }).click();
      await page.getByRole('button', { name: 'Add Heading' }).waitFor({ state: 'detached' });
      await page.getByRole('menuitem', { name: 'View' }).click();
      await page.getByRole('menuitemcheckbox', { name: 'Left panel' }).click();
      await page.getByRole('button', { name: 'Add Heading' }).waitFor();
      for (const region of ['editor-top', 'Left panel', 'Right panel'])
        await axeOn(page, `[data-region="${region}"]`, region);

      // Add blocks in document mode, select one from the outline, delete it with the keyboard.
      await page.getByRole('tab', { name: 'Add' }).click();
      await page.getByRole('button', { name: 'Add Heading' }).click();
      await page.getByRole('button', { name: 'Add Text' }).click();
      // The bar beside the chosen block copies it, moves it and deletes it.
      const bar = page.locator('[data-block-bar]');
      const chosen = () => page.locator('[data-selected]').first().getAttribute('data-selected');
      const original = await chosen();
      await axeOn(page, '[data-block-bar]', 'block bar');
      await bar.getByRole('button', { name: 'Duplicate' }).click();
      await page.waitForFunction((id) => {
        const now = document.querySelector<HTMLElement>('[data-selected]')?.dataset.selected;
        return now !== undefined && now !== id;
      }, original);
      if (!(await bar.getByRole('button', { name: 'Move down' }).isDisabled()))
        throw new Error('the copy is not the last block');
      await bar.getByRole('button', { name: 'Move up' }).click();
      await bar.locator('button[aria-label="Move down"]:enabled').waitFor();
      await bar.getByRole('button', { name: 'Delete' }).click();
      await bar.waitFor({ state: 'detached' });

      // Ctrl+scroll zooms the pages, not the browser; View puts them back.
      await first.hover();
      await page.keyboard.down('Control');
      await page.mouse.wheel(0, -100);
      await page.keyboard.up('Control');
      await page.getByRole('button', { name: 'Zoom: 116%' }).waitFor();
      await page.getByRole('menuitem', { name: 'View' }).click();
      await page.getByRole('menuitem', { name: 'Actual size' }).click();
      await page.getByRole('button', { name: 'Zoom: 100%' }).waitFor();
      await page.getByRole('tab', { name: 'Outline' }).click();
      await page.getByRole('button', { name: 'Heading: Heading' }).click();
      await page.locator('[data-selected]').first().waitFor();
      await page.getByRole('button', { name: 'Heading: Heading' }).press('Delete');
      await page.getByRole('button', { name: 'Heading: Heading' }).waitFor({ state: 'detached' });

      // Design mode: a canvas, then a QR code on it with a frame, and its position in the properties.
      await page.getByRole('radio', { name: 'Design' }).click();
      await page.getByRole('tab', { name: 'Add' }).click();
      await page.getByRole('button', { name: 'Add a design canvas' }).click();
      await page.getByRole('button', { name: 'Add QR code' }).click();
      await page.locator('[data-frame]').first().waitFor();
      await page.getByLabel('X', { exact: true }).fill('30');
      await page.getByLabel('X', { exact: true }).press('Enter');
      await saved();

      if (process.env.STUDIO_SHOTS) {
        await page.screenshot({ path: join(process.env.STUDIO_SHOTS, 'editor-design.png') });
      }

      // What was saved is what the editor shows after a reload.
      const final = await draft();
      const json = JSON.parse(final.json) as {
        sections: { page: { orientation?: string }; body: { t: string }[] }[];
      };
      const section = json.sections[0];
      if (section?.page.orientation !== 'landscape') throw new Error('orientation not saved');
      const types = section.body.map((block) => block.t).join(',');
      if (!types.includes('paragraph') || !types.includes('canvas') || types.includes('heading')) {
        throw new Error(`unexpected blocks saved: ${types}`);
      }
      await page.reload();
      await page.waitForFunction(() => document.documentElement.dataset.editorReady === 'true');
      await first.waitFor();
      await page.getByRole('link', { name: 'Back to the template' }).click();
      await page.waitForURL(/\/templates\/[^/]+$/);
    },
  );

  await journey('types, moves, selects and deletes text on the page', page, async () => {
    await page.getByRole('link', { name: 'Open editor' }).click();
    await page.waitForFunction(() => document.documentElement.dataset.editorReady === 'true');
    const [, workspaceId, templateId] =
      new URL(page.url()).pathname.match(/^\/w\/([^/]+)\/templates\/([^/]+)\/edit$/) ?? [];
    const texts = () =>
      page.evaluate(
        async ([w, t]) => {
          const response = await fetch(`/v1/workspaces/${w}/templates/${t}`);
          const body = (await response.json()) as {
            draft: { sections: { body: { t: string; runs?: { r: string; text?: string }[] }[] }[] };
          };
          return (body.draft.sections[0]?.body ?? [])
            .filter((block) => block.t === 'paragraph')
            .map((block) => (block.runs ?? []).map((run) => run.text ?? `<${run.r}>`).join(''));
        },
        [workspaceId, templateId],
      );
    const saved = async () => {
      await page.waitForTimeout(200);
      await page.getByText('Saved', { exact: true }).waitFor({ timeout: 10_000 });
    };
    // Click just inside the first paragraph: the caret goes before its first letter.
    const guide = await page.locator('[data-page="0"] [data-testid="margin-guide"]').boundingBox();
    if (!guide) throw new Error('no margin guide');
    // The keys go to the text even when a button had the focus before.
    await page.getByRole('radio', { name: 'Document' }).focus();
    await page.mouse.click(guide.x + 1, guide.y + 6);
    await page.getByTestId('caret').waitFor();
    await page.keyboard.type('Hello ');
    await page.keyboard.press('End');
    await page.keyboard.press('Enter');
    await page.keyboard.type('Second line');
    await saved();
    let now = await texts();
    if (now[0] !== 'Hello Text' || now[1] !== 'Second line')
      throw new Error(`typed: ${JSON.stringify(now)}`);

    // Select back to the line's start and replace; then delete it all and join the paragraphs.
    await page.keyboard.press('Shift+Home');
    await page.getByTestId('text-selection').first().waitFor();
    await page.keyboard.type('Two');
    await page.keyboard.press('ArrowLeft');
    await page.keyboard.press('Shift+ArrowLeft');
    await page.keyboard.press('Backspace');
    await saved();
    now = await texts();
    if (now[1] !== 'To') throw new Error(`replaced: ${JSON.stringify(now)}`);
    await page.keyboard.press('End');
    for (let i = 0; i < 3; i += 1) await page.keyboard.press('Backspace');
    await saved();
    now = await texts();
    if (now.join('|') !== 'Hello Text') throw new Error(`joined: ${JSON.stringify(now)}`);

    // Undo goes back a step with the caret where it was; the toolbar redoes it.
    await page.keyboard.press('Control+z');
    await saved();
    now = await texts();
    if (now.join('|') !== 'Hello Text|') throw new Error(`undo: ${JSON.stringify(now)}`);
    await page.getByRole('button', { name: 'Redo' }).click();
    await saved();
    now = await texts();
    if (now.join('|') !== 'Hello Text') throw new Error(`redo: ${JSON.stringify(now)}`);

    // A double click selects a word; typing replaces it.
    const box = await page.locator('[data-page="0"] [data-testid="margin-guide"]').boundingBox();
    if (!box) throw new Error('no margin guide');
    await page.mouse.dblclick(box.x + 12, box.y + 6);
    await page.getByTestId('text-selection').first().waitFor();
    await page.keyboard.type('Hi');
    await saved();
    now = await texts();
    if (now[0] !== 'Hi Text') throw new Error(`word: ${JSON.stringify(now)}`);
    // Typing at a person's pace, for the keystroke-to-screen measure.
    await page.evaluate(() => performance.clearMarks('pageloom:editor.keystroke'));
    await page.keyboard.press('End');
    await page.keyboard.type(' and some more words typed at a steady pace', { delay: 90 });
    const keystrokes = await page.evaluate(() =>
      performance
        .getEntriesByName('pageloom:editor.keystroke')
        .map((entry) => Math.round((entry as PerformanceMark).detail.ms)),
    );
    console.log(`keystroke to screen (echo), ms: ${keystrokes.sort((a, b) => a - b).join(' ')}`);
    const stages = await page.evaluate(() =>
      ['pageloom:editor.layout', 'pageloom:preview.page-render', 'pageloom:editor.page'].map(
        (name) =>
          performance
            .getEntriesByName(name)
            .slice(-40)
            .map((entry) => Math.round((entry as PerformanceMark).detail.ms))
            .sort((a, b) => a - b)
            .join(' '),
      ),
    );
    console.log(`layout in worker, ms: ${stages[0]}`);
    console.log(`page drawn in worker, ms: ${stages[1]}`);
    console.log(`keystroke to the engine's page, ms: ${stages[2]}`);
    // The caret moves with a space at the end of the text, and stays there once the page is drawn.
    const caretX = async () => {
      await page.waitForTimeout(300);
      return (await page.getByTestId('caret').boundingBox())?.x ?? Number.NaN;
    };
    const beforeSpace = await caretX();
    await page.keyboard.press('Space');
    const afterSpace = await caretX();
    if (!(afterSpace > beforeSpace + 2)) throw new Error(`space: ${beforeSpace} ${afterSpace}`);
    // A click on the empty page below the text goes to the end of the text nearest to it.
    await page.mouse.click(guide.x + 1, guide.y + 6);
    await page.mouse.click(guide.x + 600, guide.y + 200);
    const below = await caretX();
    if (Math.abs(below - afterSpace) > 0.5) throw new Error(`below: ${below} ${afterSpace}`);
    await page.getByRole('link', { name: 'Back to the template' }).click();
  });

  await journey(
    'formats text: marks, styles, alignment, sizes, fonts and the clipboard',
    page,
    async () => {
      // A workspace font, uploaded before the editor opens, appears in the font menu.
      const [, workspaceId, templateId] =
        new URL(page.url()).pathname.match(/^\/w\/([^/]+)\/templates\/([^/]+)$/) ?? [];
      const upload = await page.request.post(`${origin}/v1/workspaces/${workspaceId}/fonts`, {
        multipart: {
          file: {
            name: 'brand.ttf',
            mimeType: 'font/ttf',
            buffer: readFileSync(join(root, 'assets/fonts/NotoSansHebrew-Regular.ttf')),
          },
          family: 'Brand Sans',
        },
      });
      if (!upload.ok()) throw new Error(`font upload: ${upload.status()} ${await upload.text()}`);
      await page.getByRole('link', { name: 'Open editor' }).click();
      await page.waitForFunction(() => document.documentElement.dataset.editorReady === 'true');
      type Draft = {
        fonts?: { id: string; family: string }[];
        styles?: Record<string, { size?: number }>;
        sections: {
          body: {
            t: string;
            level?: number;
            style?: string;
            paragraph?: { align?: string };
            runs?: { r: string; text?: string; marks?: Record<string, unknown> }[];
          }[];
        }[];
      };
      const draft = () =>
        page.evaluate(
          async ([w, t]) =>
            ((await (await fetch(`/v1/workspaces/${w}/templates/${t}`)).json()) as { draft: Draft })
              .draft,
          [workspaceId, templateId],
        );
      const first = async () => {
        const found = (await draft()).sections[0]?.body.find((b) => b.runs);
        if (!found) throw new Error('no text block');
        return found;
      };
      const saved = async () => {
        await page.waitForTimeout(200);
        await page.getByText('Saved', { exact: true }).waitFor({ timeout: 10_000 });
      };
      const guide = await page
        .locator('[data-page="0"] [data-testid="margin-guide"]')
        .boundingBox();
      if (!guide) throw new Error('no margin guide');
      // The first word, bold by shortcut; the toolbar shows it.
      await page.mouse.dblclick(guide.x + 8, guide.y + 6);
      await page.getByTestId('text-selection').first().waitFor();
      await page.keyboard.press('Control+b');
      await page.getByRole('button', { name: 'Bold', pressed: true }).waitFor();
      await saved();
      let block = await first();
      if (block.runs?.[0]?.text !== 'Hi' || block.runs[0].marks?.bold !== true)
        throw new Error(`bold: ${JSON.stringify(block.runs)}`);
      // Italic, a size typed in the size box, and the colour menu.
      await page.getByRole('button', { name: 'Italic' }).click();
      await page.getByLabel('Size', { exact: true }).fill('18');
      await page.getByLabel('Size', { exact: true }).press('Enter');
      await page.getByRole('button', { name: 'Text colour' }).click();
      await page.getByRole('menuitem', { name: '#ff0000' }).click();
      await saved();
      block = await first();
      const marks = block.runs?.[0]?.marks ?? {};
      if (marks.italic !== true || marks.size !== 18 || marks.color !== '#ff0000')
        throw new Error(`marks: ${JSON.stringify(marks)}`);
      // Undo takes the colour back, with the selection.
      await page.getByRole('button', { name: 'Undo' }).click();
      await saved();
      if ((await first()).runs?.[0]?.marks?.color !== undefined) throw new Error('undo colour');
      // Centre by shortcut, then Heading 1 from the style menu.
      await page.getByTestId('text-input').press('Control+Shift+e');
      await page.getByRole('button', { name: 'Text style' }).click();
      await page.getByRole('menuitemradio', { name: 'Heading 1' }).click();
      await saved();
      let doc = await draft();
      block = await first();
      if (block.t !== 'heading' || block.level !== 1 || block.paragraph?.align !== 'center')
        throw new Error(`style: ${JSON.stringify(block)}`);
      if (doc.styles?.['Heading 1']?.size !== 20)
        throw new Error(`styles: ${JSON.stringify(doc.styles)}`);
      // A workspace font from the font menu: listed in the template, set as a mark, loaded by the worker.
      await page.getByRole('button', { name: /^Font:/ }).click();
      await page.getByRole('menuitem', { name: 'Brand Sans' }).click();
      await saved();
      doc = await draft();
      const brand = doc.fonts?.find((font) => font.family === 'Brand Sans');
      if (!brand || (await first()).runs?.[0]?.marks?.font !== brand.id)
        throw new Error(`font: ${JSON.stringify(doc.fonts)}`);
      await page
        .getByRole('button', { name: /^Font:/ })
        .getByText('Brand Sans')
        .waitFor();
      if (await page.getByText(/Could not load/).count()) throw new Error('font did not load');
      // More fonts (4.8): names drawn in their fonts, one style added, a brand font, an upload.
      await page.getByRole('button', { name: /^Font:/ }).click();
      await page.getByRole('menuitem', { name: 'More fonts…' }).click();
      const dialog = page.getByRole('dialog', { name: 'Fonts' });
      const myFonts = dialog.getByRole('region', { name: 'My fonts' });
      await myFonts.getByText('Brand Sans').waitFor();
      await dialog.getByLabel('Search fonts').fill('test');
      await dialog.getByText('Test Hebrew').waitFor();
      // Only Test Serif has a name preview; it loads for the row in view.
      await page.waitForFunction(() =>
        [...document.fonts].some(
          (face) => face.family.includes('pl-preview-Test Serif') && face.status === 'loaded',
        ),
      );
      // Arrow keys move between the rows.
      await dialog.getByRole('checkbox', { name: 'Test Serif' }).focus();
      await page.keyboard.press('ArrowDown');
      if (
        !(await dialog
          .getByRole('checkbox', { name: 'Test Hebrew' })
          .evaluate((e) => e === document.activeElement))
      )
        throw new Error('arrow keys did not move to the next font');
      await dialog.getByRole('button', { name: 'Styles of Test Serif' }).click();
      await dialog.getByRole('checkbox', { name: 'Bold', exact: true }).click();
      await myFonts.getByText('Test Serif').waitFor();
      const listed = await page.request.get(`${origin}/v1/workspaces/${workspaceId}/fonts`);
      const serif = (
        (await listed.json()) as { families: { family: string; faces: { weight: number }[] }[] }
      ).families.find((family) => family.family === 'Test Serif');
      if (serif?.faces.map((face) => face.weight).join() !== '700')
        throw new Error(`styles: ${JSON.stringify(serif)}`);
      await dialog.getByRole('checkbox', { name: 'Italic', exact: true }).waitFor();
      await myFonts.getByRole('button', { name: 'Brand font: Test Serif' }).click();
      await myFonts
        .getByRole('button', { name: 'Brand font: Test Serif', pressed: true })
        .waitFor();
      await dialog.getByLabel('Font files').setInputFiles({
        name: 'armenian.ttf',
        mimeType: 'font/ttf',
        buffer: readFileSync(join(root, 'assets/fonts/NotoSansArmenian-Regular.ttf')),
      });
      await myFonts.getByText('Noto Sans Armenian').waitFor();
      await dialog.getByLabel('Font files').setInputFiles({
        name: 'broken.ttf',
        mimeType: 'font/ttf',
        buffer: Buffer.from('not a font at all'),
      });
      await myFonts.getByText(/^broken\.ttf: (?!Unprocessable)/).waitFor();
      if (process.env.STUDIO_SHOTS) {
        await page.screenshot({ path: join(process.env.STUDIO_SHOTS, 'fonts-dialog.png') });
      }
      await axeOn(page, '[role="dialog"]', 'fonts dialog');
      await dialog.getByRole('button', { name: 'OK' }).click();
      // Brand fonts come first in the font menu.
      await page.getByRole('button', { name: /^Font:/ }).click();
      await page.getByRole('menu').getByText('Brand', { exact: true }).waitFor();
      await page.getByRole('menuitem', { name: 'Test Serif' }).first().waitFor();
      // Picking the font in use closes the menu and gives the text its focus back.
      await page.getByRole('menuitem', { name: 'Brand Sans' }).first().click();
      await page.getByRole('menu').waitFor({ state: 'hidden' });
      // A mark toggled at the caret goes to the next typed text.
      await page.getByTestId('text-input').press('End');
      await page.getByTestId('text-input').press('Control+i');
      await page.keyboard.type('!');
      await saved();
      block = await first();
      const last = block.runs?.at(-1);
      if (last?.text !== '!' || last.marks?.italic !== true)
        throw new Error(`pending: ${JSON.stringify(block.runs)}`);
      // Plain-text copy and paste: the word "Hi" again at the end.
      await page.mouse.dblclick(guide.x + 8, guide.y + 10);
      await page.getByTestId('text-selection').first().waitFor();
      await page.keyboard.press('Control+c');
      await page.keyboard.press('End');
      await page.keyboard.press('Control+v');
      await saved();
      block = await first();
      const all = (block.runs ?? []).map((run) => run.text ?? '').join('');
      if (!all.endsWith('!Hi')) throw new Error(`paste: ${all}`);
      // Clear formatting keeps the text.
      await page.getByTestId('text-input').press('Control+a');
      await page.getByRole('button', { name: 'Clear formatting' }).click();
      await saved();
      block = await first();
      if ((block.runs ?? []).some((run) => run.marks))
        throw new Error(`clear: ${JSON.stringify(block.runs)}`);
      if (process.env.STUDIO_SHOTS) {
        await page.screenshot({ path: join(process.env.STUDIO_SHOTS, 'format-bar.png') });
      }
      await page.getByRole('link', { name: 'Back to the template' }).click();
    },
  );

  await journey(
    'writes lists, links, fields and formulas with shortcuts and menus',
    page,
    async () => {
      await page.getByRole('link', { name: 'Open editor' }).click();
      await page.waitForFunction(() => document.documentElement.dataset.editorReady === 'true');
      const [, workspaceId, templateId] =
        new URL(page.url()).pathname.match(/^\/w\/([^/]+)\/templates\/([^/]+)\/edit$/) ?? [];
      type Item = {
        t: string;
        style?: string;
        paragraph?: { list?: { kind: string; level: number } };
        runs?: {
          r: string;
          text?: string;
          path?: string;
          latex?: string;
          marks?: Record<string, unknown>;
        }[];
      };
      const blocks = () =>
        page.evaluate(
          async ([w, t]) =>
            (
              (await (await fetch(`/v1/workspaces/${w}/templates/${t}`)).json()) as {
                draft: { sections: { body: Item[] }[] };
              }
            ).draft.sections[0]?.body.filter((block) => block.runs) ?? [],
          [workspaceId, templateId],
        );
      const saved = async () => {
        await page.waitForTimeout(200);
        await page.getByText('Saved', { exact: true }).waitFor({ timeout: 10_000 });
      };
      const input = page.getByTestId('text-input');
      const guide = await page
        .locator('[data-page="0"] [data-testid="margin-guide"]')
        .boundingBox();
      if (!guide) throw new Error('no margin guide');
      await page.mouse.click(guide.x + 8, guide.y + 10);
      await page.getByTestId('caret').waitFor();
      await input.press('End');
      await input.press('Enter');
      // Markdown starts a bulleted list; Tab nests an item; Enter twice in an empty item leaves it.
      await page.keyboard.type('- first');
      await input.press('Enter');
      await input.press('Tab');
      await page.keyboard.type('second');
      await input.press('Enter');
      await input.press('Enter');
      await input.press('Enter');
      await saved();
      let now = await blocks();
      const lists = now.map((b) =>
        b.paragraph?.list ? `${b.paragraph.list.kind}${b.paragraph.list.level}` : '-',
      );
      if (lists.slice(1, 4).join(',') !== 'bullet0,bullet1,-')
        throw new Error(
          `lists: ${JSON.stringify(lists)} ${JSON.stringify(now.map((b) => b.runs))}`,
        );
      if (now[2]?.runs?.[0]?.text !== 'second')
        throw new Error(`nested: ${JSON.stringify(now[2])}`);
      // The / menu: a numbered list.
      await page.keyboard.type('/');
      await page.keyboard.type('num');
      await page.getByRole('dialog', { name: 'Insert' }).getByText('Numbered list').waitFor();
      await input.press('Enter');
      await page.keyboard.type('see docs');
      // Ctrl+K links the selected word; the card at the caret removes it again.
      for (let i = 0; i < 4; i++) await input.press('Shift+ArrowLeft');
      await input.press('Control+k');
      await page.getByRole('dialog', { name: 'Link' }).getByLabel('Link').fill('example.com');
      await page.getByRole('dialog', { name: 'Link' }).getByLabel('Link').press('Enter');
      await saved();
      now = await blocks();
      let item = now[3];
      if (item?.paragraph?.list?.kind !== 'number')
        throw new Error(`slash: ${JSON.stringify(item)}`);
      const linked = item.runs?.find((run) => run.marks?.link);
      if (linked?.text !== 'docs' || linked.marks?.link !== 'https://example.com/')
        throw new Error(`link: ${JSON.stringify(item.runs)}`);
      await input.press('ArrowLeft');
      await page.getByRole('button', { name: 'Remove link' }).click();
      await saved();
      item = (await blocks())[3];
      if (item?.runs?.some((run) => run.marks))
        throw new Error(`unlink: ${JSON.stringify(item?.runs)}`);
      // Two opening braces pick a field; the / menu inserts a formula.
      await input.press('End');
      await page.keyboard.type(' {{customer.name');
      await page
        .getByRole('dialog', { name: 'Insert a data field' })
        .getByText('customer.name')
        .waitFor();
      await input.press('Enter');
      await page.keyboard.type(' ');
      await input.press('Enter');
      await page.keyboard.type('/formula');
      await input.press('Enter');
      // The structural editor: ^ enters a superscript, Tab leaves it.
      const sheet = page.getByRole('textbox', { name: 'Formula' });
      await sheet.waitFor();
      await page.keyboard.type('x^2');
      await page.keyboard.press('Tab');
      await page.keyboard.type('+1');
      await page.keyboard.press('Enter');
      await saved();
      now = await blocks();
      const field = now[3]?.runs?.find((run) => run.r === 'field');
      const formula = now[4]?.runs?.find((run) => run.r === 'formula');
      if (field?.path !== 'customer.name')
        throw new Error(`field: ${JSON.stringify(now[3]?.runs)}`);
      if (formula?.latex !== 'x^2+1') throw new Error(`formula: ${JSON.stringify(now[4])}`);
      // The Data panel puts a field at the caret too.
      await page.getByRole('tab', { name: 'Data' }).click();
      await page
        .getByRole('list', { name: 'Data fields' })
        .getByRole('button', { name: 'customer.name' })
        .click();
      await saved();
      now = await blocks();
      if ((now[4]?.runs ?? []).filter((run) => run.r === 'field').length !== 1)
        throw new Error(`panel: ${JSON.stringify(now[4]?.runs)}`);
      // Ruby over selected text from the format bar, then taken off again (adr/0226).
      await input.focus();
      await input.press('End');
      await input.press('Enter');
      await page.keyboard.type('Tokyo');
      for (let i = 0; i < 5; i++) await input.press('Shift+ArrowLeft');
      await page.getByRole('menuitem', { name: 'Format' }).click();
      await page.getByRole('menuitem', { name: 'Ruby (reading above the text)' }).click();
      await page.getByRole('dialog', { name: 'Ruby' }).getByLabel('Text above').fill('to-kyo');
      await page.getByRole('dialog', { name: 'Ruby' }).getByLabel('Text above').press('Enter');
      await saved();
      now = await blocks();
      const ruby = now[5]?.runs?.find((run) => run.r === 'ruby') as
        | { base?: string; text?: string }
        | undefined;
      if (ruby?.base !== 'Tokyo' || ruby.text !== 'to-kyo')
        throw new Error(`ruby: ${JSON.stringify(now[5]?.runs)}`);
      await page.getByRole('menuitem', { name: 'Format' }).click();
      await page.getByRole('menuitem', { name: 'Ruby (reading above the text)' }).click();
      await page
        .getByRole('dialog', { name: 'Ruby' })
        .getByRole('button', { name: 'Remove ruby' })
        .click();
      await saved();
      now = await blocks();
      if (now[5]?.runs?.map((run) => run.text).join('') !== 'Tokyo' || now[5]?.runs?.length !== 1)
        throw new Error(`ruby off: ${JSON.stringify(now[5]?.runs)}`);
      if (process.env.STUDIO_SHOTS) {
        await page.screenshot({ path: join(process.env.STUDIO_SHOTS, 'lists-links.png') });
      }
      await page.getByRole('link', { name: 'Back to the template' }).click();
    },
  );

  await journey(
    'builds a table: grid picker, Tab between cells, merge and column resizing',
    page,
    async () => {
      await page.getByRole('link', { name: 'Open editor' }).click();
      await page.waitForFunction(() => document.documentElement.dataset.editorReady === 'true');
      const [, workspaceId, templateId] =
        new URL(page.url()).pathname.match(/^\/w\/([^/]+)\/templates\/([^/]+)\/edit$/) ?? [];
      type Cell = { colspan?: number; blocks: { runs?: { r: string; text?: string }[] }[] } | null;
      type Table = { t: string; columns: { width?: unknown }[]; rows: Cell[][] };
      const table = () =>
        page.evaluate(
          async ([w, t]) =>
            (
              (await (await fetch(`/v1/workspaces/${w}/templates/${t}`)).json()) as {
                draft: { sections: { body: Table[] }[] };
              }
            ).draft.sections[0]?.body.find((block) => block.t === 'table'),
          [workspaceId, templateId],
        );
      const textOf = (cell: Cell) =>
        (cell?.blocks ?? [])
          .flatMap((block) => block.runs ?? [])
          .map((run) => run.text ?? '')
          .join('');
      const saved = async () => {
        await page.waitForTimeout(200);
        await page.getByText('Saved', { exact: true }).waitFor({ timeout: 10_000 });
      };
      const input = page.getByTestId('text-input');
      const guide = await page
        .locator('[data-page="0"] [data-testid="margin-guide"]')
        .boundingBox();
      if (!guide) throw new Error('no margin guide');
      await page.mouse.click(guide.x + 8, guide.y + 10);
      await page.getByTestId('caret').waitFor();
      await input.press('Control+End');
      await input.press('Enter');
      // The grid picker inserts a 2 by 3 table with the caret in its first cell.
      await page.getByRole('button', { name: 'Table' }).click();
      await page.getByRole('button', { name: '2 by 3 table' }).click();
      for (const [i, word] of ['Item', 'Qty', 'Price', 'Pen', '2', '5', 'Total'].entries()) {
        await page.keyboard.type(word);
        if (i < 6) await input.press('Tab');
      }
      await saved();
      let found = await table();
      const texts = found?.rows.map((row) => row.map(textOf).join(','));
      if (texts?.join('/') !== 'Item,Qty,Price/Pen,2,5/Total,,')
        throw new Error(`cells: ${JSON.stringify(texts)}`);
      // Shift+Right from the end of a cell reaches the next: a cell selection, merged from the menu.
      await input.press('Shift+ArrowRight');
      await page.getByTestId('cell-selection').first().waitFor();
      await page.getByRole('button', { name: 'Table' }).click();
      await page.getByRole('menuitem', { name: 'Merge cells' }).click();
      await saved();
      found = await table();
      if (found?.rows[2]?.[0]?.colspan !== 2 || found.rows[2]?.[1] !== null)
        throw new Error(`merge: ${JSON.stringify(found?.rows[2])}`);
      // Dragging a column edge sets the widths in points.
      const handle = await page.getByTestId('column-handle').first().boundingBox();
      if (!handle) throw new Error('no column handle');
      await page.mouse.move(handle.x + handle.width / 2, handle.y + 10);
      await page.mouse.down();
      await page.mouse.move(handle.x + handle.width / 2 + 60, handle.y + 10, { steps: 5 });
      await page.mouse.up();
      await saved();
      found = await table();
      const widths = found?.columns.map((column) => column.width) ?? [];
      if (
        !widths.every((width) => typeof width === 'number') ||
        (widths[0] as number) <= (widths[1] as number)
      )
        throw new Error(`widths: ${JSON.stringify(widths)}`);
      if (process.env.STUDIO_SHOTS) {
        await page.screenshot({ path: join(process.env.STUDIO_SHOTS, 'table.png') });
      }
      await page.getByRole('link', { name: 'Back to the template' }).click();
    },
  );

  await journey(
    'puts a picture in the text, resizes it with a handle, and describes it',
    page,
    async () => {
      await page.getByRole('link', { name: 'Open editor' }).click();
      await page.waitForFunction(() => document.documentElement.dataset.editorReady === 'true');
      const [, workspaceId, templateId] =
        new URL(page.url()).pathname.match(/^\/w\/([^/]+)\/templates\/([^/]+)\/edit$/) ?? [];
      type Picture = {
        t: string;
        width?: number;
        alt?: string;
        source: { kind: string; assetId: string };
        caption?: { runs: { text?: string }[] };
      };
      const picture = () =>
        page.evaluate(
          async ([w, t]) =>
            (
              (await (await fetch(`/v1/workspaces/${w}/templates/${t}`)).json()) as {
                draft: { sections: { body: Picture[] }[] };
              }
            ).draft.sections[0]?.body.find((block) => block.t === 'image'),
          [workspaceId, templateId],
        );
      const saved = async () => {
        await page.waitForTimeout(200);
        await page.getByText('Saved', { exact: true }).waitFor({ timeout: 10_000 });
      };
      const input = page.getByTestId('text-input');
      const guide = await page
        .locator('[data-page="0"] [data-testid="margin-guide"]')
        .boundingBox();
      if (!guide) throw new Error('no margin guide');
      await page.mouse.click(guide.x + 8, guide.y + 10);
      await page.getByTestId('caret').waitFor();
      await input.press('End');
      await input.press('Enter');
      // The picture is uploaded as an asset and selected at the caret.
      await page.getByTestId('picture-file').setInputFiles({
        name: 'logo.png',
        mimeType: 'image/png',
        buffer: readFileSync(join(root, 'tests/golden/image-blocks/assets/logo.png')),
      });
      const frame = page.getByTestId('picture-frame').first();
      await frame.waitFor();
      await saved();
      let found = await picture();
      if (found?.source.kind !== 'asset' || !found.source.assetId)
        throw new Error(`inserted: ${JSON.stringify(found)}`);
      // A corner handle makes it wider; the width is kept in points.
      const before = await frame.boundingBox();
      const handle = await page.getByTestId('picture-handle-bottom-right').first().boundingBox();
      if (!before || !handle) throw new Error('no picture handle');
      await page.mouse.move(handle.x + handle.width / 2, handle.y + handle.height / 2);
      await page.mouse.down();
      await page.mouse.move(handle.x + 30, handle.y + handle.height / 2, { steps: 5 });
      await page.mouse.up();
      await saved();
      found = await picture();
      if (typeof found?.width !== 'number') throw new Error(`width: ${JSON.stringify(found)}`);
      await page.waitForFunction(
        (width) =>
          (document.querySelector('[data-testid="picture-frame"]')?.getBoundingClientRect().width ??
            0) >
          width + 20,
        before.width,
      );
      // Its description and caption are set in Properties.
      await page.getByRole('tab', { name: 'Properties' }).click();
      await page.getByLabel('Description').fill('The Pageloom logo');
      await page.getByLabel('Description').press('Enter');
      await page.getByLabel('Caption', { exact: true }).fill('Our logo');
      await page.getByLabel('Caption', { exact: true }).press('Enter');
      await saved();
      found = await picture();
      if (found?.alt !== 'The Pageloom logo' || found.caption?.runs[0]?.text !== 'Our logo')
        throw new Error(`described: ${JSON.stringify(found)}`);
      if (process.env.STUDIO_SHOTS) {
        await page.screenshot({ path: join(process.env.STUDIO_SHOTS, 'picture.png') });
      }
      // Delete removes the selected picture.
      await page.mouse.click(handle.x - 20, handle.y - 10);
      await page.keyboard.press('Delete');
      await saved();
      if (await picture()) throw new Error('picture not deleted');
      await page.getByRole('link', { name: 'Back to the template' }).click();
    },
  );

  await journey(
    'pastes from Word and spreadsheets, Markdown, and copies within the studio',
    page,
    async () => {
      await page.getByRole('link', { name: 'Open editor' }).click();
      await page.waitForFunction(() => document.documentElement.dataset.editorReady === 'true');
      const [, workspaceId, templateId] =
        new URL(page.url()).pathname.match(/^\/w\/([^/]+)\/templates\/([^/]+)\/edit$/) ?? [];
      type Item = {
        id: string;
        t: string;
        level?: number;
        paragraph?: { list?: { kind: string; level: number } };
        runs?: { r: string; text?: string; marks?: Record<string, unknown> }[];
        rows?: ({ blocks: { runs?: { text?: string }[] }[] } | null)[][];
      };
      const body = () =>
        page.evaluate(
          async ([w, t]) =>
            (
              (await (await fetch(`/v1/workspaces/${w}/templates/${t}`)).json()) as {
                draft: { sections: { body: Item[] }[] };
              }
            ).draft.sections[0]?.body ?? [],
          [workspaceId, templateId],
        );
      const textOf = (item: Item | undefined) =>
        (item?.runs ?? []).map((run) => run.text ?? '').join('');
      const saved = async () => {
        await page.waitForTimeout(200);
        await page.getByText('Saved', { exact: true }).waitFor({ timeout: 10_000 });
      };
      // A paste event as the browser sends one, with the clipboard's types.
      // It waits until the server has the change: HTML paste loads its converter first.
      const paste = async (data: Record<string, string>) => {
        const before = JSON.stringify(await body());
        await dispatchPaste(data);
        for (let i = 0; i < 75 && JSON.stringify(await body()) === before; i++)
          await page.waitForTimeout(200);
      };
      const dispatchPaste = (data: Record<string, string>) =>
        page.getByTestId('text-input').evaluate((element, types) => {
          const transfer = new DataTransfer();
          for (const [type, value] of Object.entries(types)) transfer.setData(type, value);
          element.dispatchEvent(
            new ClipboardEvent('paste', {
              clipboardData: transfer,
              bubbles: true,
              cancelable: true,
            }),
          );
        }, data);
      const input = page.getByTestId('text-input');
      const guide = await page
        .locator('[data-page="0"] [data-testid="margin-guide"]')
        .boundingBox();
      if (!guide) throw new Error('no margin guide');
      await page.mouse.click(guide.x + 8, guide.y + 10);
      await page.getByTestId('caret').waitFor();
      await input.press('End');
      await input.press('Enter');
      // HTML from a word processor: a heading, a list with emphasis, and a link.
      await paste({
        'text/html':
          '<h2 style="font-family:Arial;font-size:20pt">Quarterly notes</h2><ul><li><b>Revenue</b> up</li><li>Costs down</li></ul><p>See <a href="https://example.com/">the report</a></p>',
        'text/plain': 'Quarterly notes\nRevenue up\nCosts down\nSee the report',
      });
      await saved();
      let now = await body();
      const at = now.findIndex((item) => textOf(item) === 'Quarterly notes');
      const pasted = now.slice(at, at + 4);
      const heading = pasted[0];
      if (heading?.level !== 2 || textOf(heading) !== 'Quarterly notes')
        throw new Error(`heading: ${JSON.stringify(pasted)}`);
      const items = pasted.slice(1, 3).filter((item) => item.paragraph?.list?.kind === 'bullet');
      if (items.length !== 2 || items[0]?.runs?.[0]?.marks?.bold !== true)
        throw new Error(`list: ${JSON.stringify(items)}`);
      const link = pasted.flatMap((item) => item.runs ?? []).find((run) => run.marks?.link);
      if (link?.text !== 'the report') throw new Error(`link: ${JSON.stringify(pasted)}`);
      // Cells from a spreadsheet make a table.
      await input.press('Enter');
      await paste({ 'text/plain': 'Item\tQty\nPen\t2\nInk\t5\n' });
      await saved();
      now = await body();
      const grids = now
        .filter((item) => item.t === 'table')
        .map((table) =>
          (table.rows ?? [])
            .map((row) => row.map((cell) => cell?.blocks[0]?.runs?.[0]?.text ?? '').join(','))
            .join('/'),
        );
      if (!grids.includes('Item,Qty/Pen,2/Ink,5'))
        throw new Error(`grid: ${JSON.stringify(grids)}`);
      // Markdown is read as Markdown, in the empty paragraph after the new table.
      await paste({ 'text/plain': '## Next steps\n- [ ] call the printer\n- [x] send **proofs**' });
      await saved();
      now = await body();
      const checks = now.filter((item) => item.paragraph?.list?.kind === 'check');
      if (
        checks.length !== 2 ||
        !now.some((item) => item.t === 'heading' && textOf(item) === 'Next steps')
      )
        throw new Error(`markdown: ${JSON.stringify(now.slice(-4))}`);
      // Copying the heading and pasting it back gives an equal heading with a new ID.
      await input.press('ArrowUp');
      await input.press('ArrowUp');
      await input.press('Home');
      await input.press('Shift+End');
      const copied = await page.getByTestId('text-input').evaluate((element) => {
        const transfer = new DataTransfer();
        element.dispatchEvent(
          new ClipboardEvent('copy', { clipboardData: transfer, bubbles: true, cancelable: true }),
        );
        return Object.fromEntries(transfer.types.map((type) => [type, transfer.getData(type)]));
      });
      if (
        !copied['application/x-pageloom+json'] ||
        !copied['text/html']?.includes('data-pageloom-fragment')
      )
        throw new Error(`copy: ${JSON.stringify(Object.keys(copied))}`);
      await input.press('End');
      await input.press('Enter');
      await paste(copied);
      await saved();
      now = await body();
      const copies = now.filter((item) => item.t === 'heading' && textOf(item) === 'Next steps');
      if (copies.length !== 2 || copies[0]?.id === copies[1]?.id)
        throw new Error(`round trip: ${JSON.stringify(copies)}`);
      if (process.env.STUDIO_SHOTS) {
        await page.screenshot({ path: join(process.env.STUDIO_SHOTS, 'paste.png') });
      }
      await page.getByRole('link', { name: 'Back to the template' }).click();
    },
  );

  await journey(
    'types in other scripts: an input method, Arabic in English text, and Hindi',
    page,
    async () => {
      await page.getByRole('link', { name: 'Open editor' }).click();
      await page.waitForFunction(() => document.documentElement.dataset.editorReady === 'true');
      const [, workspaceId, templateId] =
        new URL(page.url()).pathname.match(/^\/w\/([^/]+)\/templates\/([^/]+)\/edit$/) ?? [];
      const texts = () =>
        page.evaluate(
          async ([w, t]) => {
            const response = await fetch(`/v1/workspaces/${w}/templates/${t}`);
            const body = (await response.json()) as {
              draft: { sections: { body: { runs?: { text?: string }[] }[] }[] };
            };
            return (body.draft.sections[0]?.body ?? []).map((block) =>
              (block.runs ?? []).map((run) => run.text ?? '').join(''),
            );
          },
          [workspaceId, templateId],
        );
      const saved = async () => {
        await page.waitForTimeout(300);
        await page.getByText('Saved', { exact: true }).waitFor({ timeout: 10_000 });
      };
      const input = page.getByTestId('text-input');
      const guide = await page
        .locator('[data-page="0"] [data-testid="margin-guide"]')
        .boundingBox();
      if (!guide) throw new Error('no margin guide');
      // A new paragraph after the first block.
      await page.mouse.click(guide.x + 8, guide.y + 10);
      await page.getByTestId('caret').waitFor();
      await input.press('End');
      await input.press('Enter');
      // An empty paragraph has a line for the caret.
      await page.getByTestId('caret').waitFor();
      await saved();
      const start = (await texts()).length;

      // An input method: the composed text shows underlined at the caret, then goes in as one step.
      const cdp = await page.context().newCDPSession(page);
      await cdp.send('Input.imeSetComposition', {
        text: 'にほ',
        selectionStart: 2,
        selectionEnd: 2,
      });
      await page.getByTestId('composition').getByText('にほ').waitFor();
      await cdp.send('Input.imeSetComposition', {
        text: '日本',
        selectionStart: 2,
        selectionEnd: 2,
      });
      await page.getByTestId('composition').getByText('日本').waitFor();
      await cdp.send('Input.insertText', { text: '日本' });
      await page.getByTestId('composition').waitFor({ state: 'detached' });
      await saved();
      let now = await texts();
      if (!now.includes('日本') || now.length !== start)
        throw new Error(`composed: ${JSON.stringify(now)}`);
      await input.press('Control+z');
      await saved();
      now = await texts();
      if (now.includes('日本')) throw new Error(`undo composed: ${JSON.stringify(now)}`);

      // Arabic inside English: the arrows move as the line is drawn.
      await page.keyboard.insertText('ab سلام cd');
      await saved();
      await page.waitForTimeout(500);
      if (!(await texts()).includes('ab سلام cd')) throw new Error('Arabic not typed');
      await input.press('Home');
      const caretX = async () => {
        await page.waitForTimeout(50);
        return (await page.getByTestId('caret').boundingBox())?.x ?? Number.NaN;
      };
      const xs = [await caretX()];
      for (let i = 0; i < 10; i++) {
        await input.press('ArrowRight');
        xs.push(await caretX());
      }
      if (!xs.every((x, i) => i === 0 || x > (xs[i - 1] as number)))
        throw new Error(`visual moves: ${JSON.stringify(xs.map(Math.round))}`);
      // Where the direction changes the caret shows a second place.
      await input.press('Home');
      for (let i = 0; i < 3; i++) await input.press('ArrowRight');
      await page.getByTestId('caret-alt').waitFor();
      // "b " and the first two Arabic letters: two rectangles as drawn.
      await input.press('Home');
      await input.press('ArrowRight');
      for (let i = 0; i < 4; i++) await input.press('Shift+ArrowRight');
      await page.waitForTimeout(100);
      const rects = await page.getByTestId('text-selection').count();
      if (rects !== 2) throw new Error(`mixed selection: ${rects} rectangles`);

      // Hindi: Backspace takes a whole cluster, never half of a conjunct.
      await input.press('End');
      await page.keyboard.insertText(' नमस्ते');
      await saved();
      await input.press('Backspace');
      await saved();
      const line = (await texts()).find((text) => text.startsWith('ab سلام cd'));
      const expected = await page.evaluate(() => {
        const text = 'ab سلام cd नमस्ते';
        const parts = [...new Intl.Segmenter(undefined, { granularity: 'grapheme' }).segment(text)];
        return text.slice(0, parts.at(-1)?.index);
      });
      if (line !== expected)
        throw new Error(`Hindi: ${JSON.stringify(line)} (${JSON.stringify(expected)})`);
      if (process.env.STUDIO_SHOTS) {
        await page.screenshot({ path: join(process.env.STUDIO_SHOTS, 'scripts.png') });
      }
      await page.getByRole('link', { name: 'Back to the template' }).click();
    },
  );

  await journey(
    'works by keyboard alone, with a text mirror for screen readers, and passes axe',
    page,
    async () => {
      await page.getByRole('link', { name: 'Open editor' }).click();
      await page.waitForFunction(() => document.documentElement.dataset.editorReady === 'true');
      const [, workspaceId, templateId] =
        new URL(page.url()).pathname.match(/^\/w\/([^/]+)\/templates\/([^/]+)\/edit$/) ?? [];
      const first = () =>
        page.evaluate(
          async ([w, t]) =>
            (
              (await (await fetch(`/v1/workspaces/${w}/templates/${t}`)).json()) as {
                draft: {
                  sections: {
                    body: { runs?: { text?: string; marks?: { bold?: boolean } }[] }[];
                  }[];
                };
              }
            ).draft.sections[0]?.body[0],
          [workspaceId, templateId],
        );
      const saved = async () => {
        await page.waitForTimeout(300);
        await page.getByText('Saved', { exact: true }).waitFor({ timeout: 10_000 });
      };
      const focused = () =>
        page.evaluate(() => {
          const element = document.activeElement as HTMLElement | null;
          return (
            element?.getAttribute('aria-label') ??
            element?.textContent?.split(':')[0] ??
            element?.tagName
          );
        });
      // Which wait timed out, in the error.
      const step = async (name: string, wait: Promise<unknown>) => {
        try {
          await wait;
        } catch (error) {
          throw new Error(
            `${name}: ${(error as Error).message.split('\n')[0]} (focus ${await focused()})`,
          );
        }
      };
      const announced = async (text: RegExp) => {
        try {
          await page.getByTestId('announcer').filter({ hasText: text }).waitFor({ timeout: 5000 });
        } catch {
          throw new Error(
            `announced ${text}: "${await page.getByTestId('announcer').textContent()}"`,
          );
        }
      };
      // F6 goes round the regions: top bar, formatting (skipped while it has nothing to format), left
      // panel, then the text.
      await page.keyboard.press('F6');
      if ((await focused()) !== 'Back to the template') throw new Error(`F6 1: ${await focused()}`);
      await page.keyboard.press('F6');
      if (
        !(await page
          .locator('[aria-label="Left panel"]')
          .evaluate((e) => e.contains(document.activeElement)))
      )
        throw new Error(`F6 2: ${await focused()}`);
      await page.keyboard.press('F6');
      await step('caret after F6', page.getByTestId('caret').waitFor({ timeout: 10_000 }));
      // The focus follows the caret within a few frames (the text exists once the pages are laid out).
      await step(
        'text focus after F6',
        page.waitForFunction(
          () => document.activeElement?.matches('[data-editor-input]') ?? false,
          undefined,
          { timeout: 5000 },
        ),
      );
      if ((await focused()) !== 'Text') throw new Error(`F6 4: ${await focused()}`);
      // The text input says where the caret is; the mirror holds the text around it.
      const where = await page.locator('#caret-where').textContent();
      if (!where) throw new Error('no caret description');
      const mirror = page.getByTestId('text-mirror');
      if (!(await mirror.locator('[aria-current="true"]').count()))
        throw new Error('mirror has no current block');
      const snapshot = await mirror.ariaSnapshot();
      if (!/heading|paragraph|list/.test(snapshot)) throw new Error(`mirror: ${snapshot}`);
      // Alt+F10 to the toolbar, arrows to Bold, Enter turns it on, Escape back to the text.
      await page.keyboard.press('Alt+F10');
      if ((await focused()) !== 'Text style') throw new Error(`Alt+F10: ${await focused()}`);
      for (let i = 0; i < 12 && (await focused()) !== 'Bold'; i++)
        await page.keyboard.press('ArrowRight');
      if ((await focused()) !== 'Bold') throw new Error(`arrows: ${await focused()}`);
      // One Tab stop for the whole bar.
      const tabbable = await page
        .locator('[role="toolbar"][aria-label="Formatting"] [tabindex="0"]')
        .count();
      if (tabbable !== 1) throw new Error(`toolbar tab stops: ${tabbable}`);
      await page.keyboard.press('Enter');
      await announced(/Bold on/);
      await page.keyboard.press('Escape');
      await step(
        'text after Escape',
        page.waitForFunction(
          () => (document.activeElement as HTMLElement)?.dataset.testid === 'text-input',
          undefined,
          { timeout: 10_000 },
        ),
      );
      await page.keyboard.type('Keys');
      await saved();
      const typed = (await first())?.runs?.find((run) => run.text === 'Keys');
      if (typed?.marks?.bold !== true)
        throw new Error(`bold by keyboard: ${JSON.stringify((await first())?.runs)}`);
      await page.keyboard.press('Control+z');
      await announced(/Undone/);
      // Escape selects the block; Down goes to the next; Enter edits its text.
      await page.keyboard.press('Escape');
      await page.keyboard.press('ArrowDown');
      await announced(/selected/);
      await page.keyboard.press('Enter');
      await step('caret after block Enter', page.getByTestId('caret').waitFor({ timeout: 10_000 }));
      if ((await focused()) !== 'Text') throw new Error(`block Enter: ${await focused()}`);
      // axe on the mirror, the toolbars and the panels.
      await page.addScriptTag({ path: axePath });
      const violations = await page.evaluate(async () => {
        const axe = (
          window as unknown as {
            axe: {
              run: (
                c: unknown,
                o: unknown,
              ) => Promise<{
                violations: { id: string; impact: string; nodes: { target: string[] }[] }[];
              }>;
            };
          }
        ).axe;
        const result = await axe.run(
          {
            include: [
              ['[data-testid="text-mirror"]'],
              ['[role="toolbar"][aria-label="Formatting"]'],
              ['[data-region="editor-top"]'],
              ['[aria-label="Left panel"]'],
              ['[aria-label="Right panel"]'],
            ],
          },
          { runOnly: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'] },
        );
        return result.violations.map(
          (v) => `${v.id} (${v.impact}): ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`,
        );
      });
      if (violations.length > 0) throw new Error(`axe: ${violations.join(' | ')}`);
      await page.getByRole('link', { name: 'Back to the template' }).click();
    },
  );

  await journey(
    'finds and replaces, counts words, jumps by heading and adds contents',
    page,
    async () => {
      await page.getByRole('link', { name: 'Open editor' }).click();
      await page.waitForFunction(() => document.documentElement.dataset.editorReady === 'true');
      const [, workspaceId, templateId] =
        new URL(page.url()).pathname.match(/^\/w\/([^/]+)\/templates\/([^/]+)\/edit$/) ?? [];
      const blocks = () =>
        page.evaluate(
          async ([w, t]) =>
            (
              (await (await fetch(`/v1/workspaces/${w}/templates/${t}`)).json()) as {
                draft: {
                  sections: {
                    body: { id: string; t: string; runs?: { text?: string; marks?: object }[] }[];
                  }[];
                };
              }
            ).draft.sections[0]?.body ?? [],
          [workspaceId, templateId],
        );
      const texts = async () =>
        (await blocks()).map((block) => (block.runs ?? []).map((run) => run.text ?? '').join(''));
      const saved = async () => {
        await page.waitForTimeout(300);
        await page.getByText('Saved', { exact: true }).waitFor({ timeout: 10_000 });
      };
      const statusIs = (text: string) =>
        page.waitForFunction(
          (want) => document.querySelector('[data-testid="find-status"]')?.textContent === want,
          text,
          { timeout: 10_000 },
        );
      const input = page.getByTestId('text-input');
      const inText = () =>
        page.waitForFunction(
          () => document.activeElement?.matches('[data-editor-input]') ?? false,
          undefined,
          { timeout: 10_000 },
        );
      const guide = await page
        .locator('[data-page="0"] [data-testid="margin-guide"]')
        .boundingBox();
      if (!guide) throw new Error('no margin guide');
      await page.mouse.click(guide.x + 8, guide.y + 10);
      await page.getByTestId('caret').waitFor();
      await input.press('End');
      await input.press('Enter');
      await page.keyboard.insertText('zorbo Zorbo zorbos');
      await saved();

      // Ctrl+F: every match is highlighted; case and whole words narrow it.
      await input.press('Control+f');
      const find = page
        .getByRole('searchbox', { name: 'Find' })
        .or(page.getByLabel('Find', { exact: true }));
      await find.fill('zorbo');
      await statusIs('3 matches');
      await page.getByTestId('find-match').first().waitFor();
      if ((await page.getByTestId('find-match').count()) < 3) throw new Error('highlights');
      await page.getByRole('button', { name: 'Match case' }).click();
      await statusIs('2 matches');
      await page.getByRole('button', { name: 'Match case' }).click();
      await page.getByRole('button', { name: 'Whole words' }).click();
      await statusIs('2 matches');
      await find.press('Enter');
      await statusIs('1 of 2');
      await find.press('Enter');
      await statusIs('2 of 2');
      await find.press('Shift+Enter');
      await statusIs('1 of 2');

      // Replace one, then all: each is one undo step and keeps the text's look.
      await page.getByRole('button', { name: 'Replace…' }).click();
      await page.getByLabel('Replace with').fill('quux');
      await page.getByRole('button', { name: 'Replace', exact: true }).click();
      await statusIs('1 of 1');
      await saved();
      if (!(await texts()).includes('quux Zorbo zorbos')) throw new Error('replace one');
      await page.getByRole('button', { name: 'Replace all' }).click();
      await statusIs('No matches');
      await page.getByTestId('announcer').getByText('Replaced 1 match').waitFor();
      await saved();
      if (!(await texts()).includes('quux quux zorbos')) throw new Error('replace all');
      await find.press('Escape');
      await page.getByRole('search', { name: 'Find and replace' }).waitFor({ state: 'detached' });
      if ((await page.getByTestId('find-match').count()) !== 0) throw new Error('highlights left');
      await inText();
      await input.press('Control+z');
      await saved();
      if (!(await texts()).includes('quux Zorbo zorbos')) throw new Error('undo replace all');
      await input.press('Control+z');
      await saved();
      if (!(await texts()).includes('zorbo Zorbo zorbos')) throw new Error('undo replace');

      // Ctrl+F with a word selected searches for it.
      await input.press('End');
      for (let i = 0; i < 6; i++) await input.press('Shift+ArrowLeft');
      await input.press('Control+f');
      if ((await find.inputValue()) !== 'zorbos') throw new Error('find from selection');
      await statusIs('1 match');
      await find.press('Escape');

      // Word count: the whole template, or the selection.
      await inText();
      await input.press('End');
      await input.press('Shift+Home');
      await input.press('Control+Shift+c');
      const count = page.getByRole('dialog', { name: /word count/i });
      await count.waitFor();
      if ((await count.getByTestId('count-words').textContent())?.trim() !== '3')
        throw new Error(`selection words: ${await count.getByTestId('count-words').textContent()}`);
      await page.keyboard.press('Escape');
      await count.waitFor({ state: 'detached' });
      const label = (await page.getByTestId('word-count').textContent()) ?? '';
      const total = Number(label.match(/\d+/)?.[0]);
      if (!(total > 3)) throw new Error(`word count: ${label}`);

      // A heading, listed in the outline; clicking it puts the caret there.
      await inText();
      await input.press('End');
      await input.press('Enter');
      await page.keyboard.type('/');
      await page.keyboard.type('heading 1');
      await page.getByRole('dialog', { name: 'Insert' }).getByText('Heading 1').waitFor();
      await input.press('Enter');
      await page.keyboard.insertText('Zorbo chapter');
      await input.press('Enter');
      await page.keyboard.insertText('After the chapter');
      await saved();
      await page.getByRole('tab', { name: 'Outline' }).click();
      const entry = page
        .getByTestId('headings-outline')
        .getByRole('button', { name: /^Zorbo chapter, heading level 1/ });
      await entry.click();
      // The text input holds the heading's text, with the caret at its start, and has the focus.
      await page.waitForFunction(
        () => {
          const input = document.activeElement as HTMLTextAreaElement | null;
          return (
            input?.matches('[data-editor-input]') &&
            input.value === 'Zorbo chapter' &&
            input.selectionStart === 0
          );
        },
        undefined,
        { timeout: 10_000 },
      );
      await page.keyboard.insertText('X');
      await saved();
      if (!(await texts()).includes('XZorbo chapter')) throw new Error('outline caret');
      await input.press('Control+z');
      await saved();

      // /contents puts a table of contents before the paragraph, listing the heading.
      await input.press('End');
      await input.press('ArrowDown');
      await input.press('End');
      await input.press('Enter');
      await page.keyboard.type('/');
      await page.keyboard.type('contents');
      await page.getByRole('dialog', { name: 'Insert' }).getByText('Contents').waitFor();
      await input.press('Enter');
      await saved();
      const now = await blocks();
      const toc = now.findIndex((block) => block.t === 'toc');
      if (toc < 0) throw new Error(`no contents: ${JSON.stringify(now.map((b) => b.t))}`);
      if (process.env.STUDIO_SHOTS) {
        await page.screenshot({ path: join(process.env.STUDIO_SHOTS, 'find-contents.png') });
      }
      await page.getByRole('link', { name: 'Back to the template' }).click();
    },
  );

  await journey(
    'edits the header and footer on the page: page numbers, variants, and back to the body',
    page,
    async () => {
      await page.getByRole('link', { name: 'Open editor' }).click();
      await page.waitForFunction(() => document.documentElement.dataset.editorReady === 'true');
      const [, workspaceId, templateId] =
        new URL(page.url()).pathname.match(/^\/w\/([^/]+)\/templates\/([^/]+)\/edit$/) ?? [];
      const section = () =>
        page.evaluate(
          async ([w, t]) =>
            (
              (await (await fetch(`/v1/workspaces/${w}/templates/${t}`)).json()) as {
                draft: {
                  sections: {
                    header?: Record<string, { runs?: { r: string; text?: string }[] }[] | null>;
                    footer?: Record<string, { runs?: { r: string; text?: string }[] }[] | null>;
                    body: { runs?: { text?: string }[] }[];
                  }[];
                };
              }
            ).draft.sections[0],
          [workspaceId, templateId],
        );
      const runsOf = (
        set: Record<string, { runs?: { r: string; text?: string }[] }[] | null> | undefined,
        variant: string,
      ) => (set?.[variant] ?? []).flatMap((block) => block.runs ?? []);
      const saved = async () => {
        await page.waitForTimeout(300);
        await page.getByText('Saved', { exact: true }).waitFor({ timeout: 10_000 });
      };
      const bar = page.getByRole('toolbar', { name: 'Header and footer options' });
      const label = page.getByTestId('running-label');
      const inText = () =>
        page.waitForFunction(
          () => document.activeElement?.matches('[data-editor-input]') ?? false,
          undefined,
          { timeout: 10_000 },
        );
      const pageBox = await page.locator('[data-page="0"]').boundingBox();
      const guide = await page
        .locator('[data-page="0"] [data-testid="margin-guide"]')
        .boundingBox();
      if (!pageBox || !guide) throw new Error('no page');
      const bodyBefore = JSON.stringify((await section())?.body);

      // Double-click the top margin: the header opens with the body dimmed.
      await page.mouse.dblclick(guide.x + 40, pageBox.y + (guide.y - pageBox.y) / 2);
      await bar.waitFor();
      if (!/^Header/.test((await label.textContent()) ?? '')) throw new Error('not the header');
      await page.getByTestId('running-outline').waitFor();
      await page.getByTestId('body-dim').first().waitFor();
      await inText();
      await page.keyboard.press('Control+a');
      await page.keyboard.insertText('Acme Ltd');
      await saved();
      const variant = ((await label.textContent()) ?? '').includes('first') ? 'first' : 'default';
      let now = await section();
      if (!runsOf(now?.header, variant).some((run) => run.text === 'Acme Ltd'))
        throw new Error(`header: ${JSON.stringify(now?.header)}`);
      if (JSON.stringify(now?.body) !== bodyBefore) throw new Error('body changed');

      // Escape goes back to the body; Ctrl+Alt+O then F opens the footer of the caret's page.
      await page.keyboard.press('Escape');
      await bar.waitFor({ state: 'detached' });
      await page.mouse.click(guide.x + 8, guide.y + 10);
      await page.getByTestId('caret').waitFor();
      await page.keyboard.press('Control+Alt+o');
      await page.keyboard.press('f');
      await bar.waitFor();
      if (!/^Footer/.test((await label.textContent()) ?? '')) throw new Error('not the footer');
      await inText();
      await page.keyboard.press('Control+a');
      await page.keyboard.press('Delete');
      await bar.getByRole('button', { name: /^Insert/ }).click();
      await page.getByRole('menuitem', { name: 'Page X of Y' }).click();
      await saved();
      now = await section();
      const footerVariant = ((await label.textContent()) ?? '').includes('first')
        ? 'first'
        : 'default';
      const footer = runsOf(now?.footer, footerVariant).map((run) => run.r);
      if (!footer.includes('pageNumber') || !footer.includes('pageCount'))
        throw new Error(`footer: ${JSON.stringify(now?.footer)}`);

      if (process.env.STUDIO_SHOTS) {
        await page.screenshot({ path: join(process.env.STUDIO_SHOTS, 'footer-editing.png') });
      }
      // The section's page numbers can start again at a number.
      const start = bar.getByLabel("Start this section's page numbers at");
      await start.fill('5');
      await start.press('Enter');
      await saved();
      const numbered = await page.evaluate(
        async ([w, t]) =>
          (
            (await (await fetch(`/v1/workspaces/${w}/templates/${t}`)).json()) as {
              draft: { sections: { numbering?: string; firstNumber?: number }[] };
            }
          ).draft.sections[0],
        [workspaceId, templateId],
      );
      if (numbered?.numbering !== 'section' || numbered.firstNumber !== 5)
        throw new Error(`numbering: ${JSON.stringify(numbered)}`);
      await start.fill('');
      await start.press('Enter');
      await saved();

      // A different last page: its own footer, turned off again.
      await bar.getByLabel('Different last page').click();
      await saved();
      now = await section();
      if (!now?.footer || !('last' in now.footer)) throw new Error('no last-page footer');
      await bar.getByLabel('Different last page').click();
      await saved();
      now = await section();
      if (now?.footer && 'last' in now.footer) throw new Error('last-page footer left');

      // Close: the body edits again.
      await bar.getByRole('button', { name: 'Close' }).click();
      await bar.waitFor({ state: 'detached' });
      if ((await page.getByTestId('body-dim').count()) !== 0) throw new Error('still dimmed');
      if ((await page.getByText('Delete block').count()) !== 0) throw new Error('footer selected');
      if (process.env.STUDIO_SHOTS) {
        await page.screenshot({ path: join(process.env.STUDIO_SHOTS, 'header-footer.png') });
      }
      await page.getByRole('link', { name: 'Back to the template' }).click();
    },
  );

  await journey(
    'formats a table: header rows, style presets, cell background and alignment, row height',
    page,
    async () => {
      await page.getByRole('link', { name: 'Open editor' }).click();
      await page.waitForFunction(() => document.documentElement.dataset.editorReady === 'true');
      const [, workspaceId, templateId] =
        new URL(page.url()).pathname.match(/^\/w\/([^/]+)\/templates\/([^/]+)\/edit$/) ?? [];
      type Cell = {
        valign?: string;
        background?: { color: string };
        borders?: Record<string, { width: number }>;
      };
      type Table = {
        id: string;
        t: string;
        headerRows?: number;
        repeatHeaderRows?: boolean;
        rowHeights?: { mode: string; value?: number }[];
        rows?: (Cell | null)[][];
      };
      const tables = () =>
        page.evaluate(
          async ([w, t]) =>
            (
              (await (await fetch(`/v1/workspaces/${w}/templates/${t}`)).json()) as {
                draft: { sections: { body: Table[] }[] };
              }
            ).draft.sections[0]?.body.filter((block) => block.t === 'table') ?? [],
          [workspaceId, templateId],
        );
      const saved = async () => {
        await page.waitForTimeout(300);
        await page.getByText('Saved', { exact: true }).waitFor({ timeout: 10_000 });
      };
      const input = page.getByTestId('text-input');
      const before = (await tables()).map((table) => table.id);
      const guide = await page
        .locator('[data-page="0"] [data-testid="margin-guide"]')
        .boundingBox();
      if (!guide) throw new Error('no margin guide');
      await page.mouse.click(guide.x + 8, guide.y + 10);
      await page.getByTestId('caret').waitFor();
      await input.press('End');
      await input.press('Enter');
      await page.keyboard.type('/');
      await page.keyboard.type('table');
      await page.getByRole('dialog', { name: 'Insert' }).getByText('Table').first().waitFor();
      await input.press('Enter');
      await saved();
      const added = (await tables()).find((table) => !before.includes(table.id));
      if (!added) throw new Error('no table');
      const find = async () => (await tables()).find((table) => table.id === added.id) as Table;

      // The caret's cell: its properties show in the right panel.
      await page.getByRole('tab', { name: 'Properties' }).click();
      const panel = page.getByRole('region', { name: 'Table' });
      await panel.getByTestId('cell-scope').getByText('This cell').waitFor();
      await panel.getByLabel('Header rows', { exact: true }).selectOption('2');
      await panel.getByLabel('Repeat header rows on each page').click();
      await panel.getByRole('button', { name: 'Middle' }).click();
      await panel.getByLabel('Background', { exact: true }).fill('#ffeeaa');
      await panel.getByLabel('Row height', { exact: true }).selectOption('exact');
      await saved();
      let table = await find();
      const first = table.rows?.[0]?.[0];
      if (table.headerRows !== 2 || table.repeatHeaderRows !== false)
        throw new Error(`header: ${JSON.stringify(table)}`);
      if (first?.valign !== 'middle' || first.background?.color !== '#ffeeaa')
        throw new Error(`cell: ${JSON.stringify(first)}`);
      if (table.rowHeights?.[0]?.mode !== 'exact')
        throw new Error(`height: ${JSON.stringify(table.rowHeights)}`);

      // Zebra: lines between rows and every other body row shaded; Grid goes back.
      await panel.getByRole('button', { name: 'Zebra' }).click();
      await saved();
      table = await find();
      if (table.rows?.[1]?.[0]?.borders?.left?.width !== 0)
        throw new Error(`zebra: ${JSON.stringify(table.rows)}`);
      await page.keyboard.press('Control+z');
      await saved();
      table = await find();
      if (table.rows?.[1]?.[0]?.borders) throw new Error('undo zebra');
      if (process.env.STUDIO_SHOTS) {
        await page.screenshot({ path: join(process.env.STUDIO_SHOTS, 'table-props.png') });
      }
      await page.getByRole('link', { name: 'Back to the template' }).click();
    },
  );

  await journey(
    'fills a table from data: columns, formats, row styles and columns from a list',
    page,
    async () => {
      await page.getByRole('link', { name: 'Open editor' }).click();
      await page.waitForFunction(() => document.documentElement.dataset.editorReady === 'true');
      const [, workspaceId, templateId] =
        new URL(page.url()).pathname.match(/^\/w\/([^/]+)\/templates\/([^/]+)\/edit$/) ?? [];
      // The studio shows sample data read-only: seed a list through the draft API, then reload.
      await page.evaluate(
        async ([w, t]) => {
          const url = `/v1/workspaces/${w}/templates/${t}`;
          const body = (await (await fetch(url)).json()) as {
            draft: Record<string, unknown>;
            draftRevision: number;
          };
          const template = {
            ...body.draft,
            sampleData: {
              ...(body.draft.sampleData as object),
              lines: [
                { name: 'Paper', qty: 12, price: 4.5, sales: [3, 4] },
                { name: 'Ink', qty: 2, price: 30, sales: [1, 1] },
              ],
              months: [{ label: 'Jan' }, { label: 'Feb' }],
            },
          };
          const saved = await fetch(`${url}/draft`, {
            method: 'PUT',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ template, revision: body.draftRevision }),
          });
          if (!saved.ok) throw new Error(`seed: ${saved.status} ${await saved.text()}`);
        },
        [workspaceId, templateId],
      );
      await page.reload();
      await page.waitForFunction(() => document.documentElement.dataset.editorReady === 'true');
      type Column = {
        path?: string;
        format?: { type: string; currency?: string };
        align?: string;
        header?: unknown;
      };
      type Table = {
        id: string;
        t: string;
        binding?: string;
        rows?: unknown[];
        columns: Column[];
        rowStyleWhen?: { when: string; style: { bold?: boolean } }[];
        columnsFrom?: { binding: string; cell: { path: string }[]; insertAfter?: string };
      };
      const tables = () =>
        page.evaluate(
          async ([w, t]) =>
            (
              (await (await fetch(`/v1/workspaces/${w}/templates/${t}`)).json()) as {
                draft: { sections: { body: Table[] }[] };
              }
            ).draft.sections[0]?.body.filter((block) => block.t === 'table') ?? [],
          [workspaceId, templateId],
        );
      const saved = async () => {
        await page.waitForTimeout(300);
        await page.getByText('Saved', { exact: true }).waitFor({ timeout: 10_000 });
      };
      const input = page.getByTestId('text-input');
      const before = (await tables()).map((table) => table.id);
      const guide = await page
        .locator('[data-page="0"] [data-testid="margin-guide"]')
        .boundingBox();
      if (!guide) throw new Error('no margin guide');
      await page.mouse.click(guide.x + 8, guide.y + 10);
      await page.getByTestId('caret').waitFor();
      await input.press('End');
      await input.press('Enter');
      await page.keyboard.type('/');
      await page.keyboard.type('table');
      await page.getByRole('dialog', { name: 'Insert' }).getByText('Table').first().waitFor();
      await input.press('Enter');
      await saved();
      // The caret is in the first header cell: name the column after a field.
      await page.keyboard.type('Name');
      await saved();
      const added = (await tables()).find((table) => !before.includes(table.id));
      if (!added) throw new Error('no table');
      const find = async () => (await tables()).find((table) => table.id === added.id) as Table;

      await page.getByRole('tab', { name: 'Properties' }).click();
      const rowsFrom = page.getByRole('group', { name: 'Rows from data' });
      await rowsFrom.getByLabel('List', { exact: true }).selectOption('lines');
      await rowsFrom.getByRole('button', { name: 'Fill rows from lines' }).click();
      await saved();
      let table = await find();
      if (
        table.binding !== 'lines' ||
        table.rows !== undefined ||
        table.columns[0]?.path !== 'name'
      )
        throw new Error(`bind: ${JSON.stringify(table)}`);

      const data = page.getByRole('region', { name: 'Table data' });
      await data.getByLabel('Column 2 value', { exact: true }).selectOption('price');
      await data.getByLabel('Column 2 format', { exact: true }).selectOption('currency');
      await data.getByLabel('Column 2 alignment', { exact: true }).selectOption('end');
      await data.getByLabel('Column 2 currency code', { exact: true }).fill('usd');
      await data.getByLabel('Column 2 footer', { exact: true }).click();
      await saved();
      table = await find();
      const second = table.columns[1];
      if (
        second?.path !== 'price' ||
        second.format?.type !== 'currency' ||
        second.format.currency !== 'USD' ||
        second.align !== 'end'
      )
        throw new Error(`column: ${JSON.stringify(second)}`);

      // A row style: a broken condition is not saved; a good one is.
      await data.getByRole('button', { name: 'Add row style' }).click();
      const condition = data.getByLabel('Rule 1 condition', { exact: true });
      await condition.fill('qty >');
      await data.getByText('Row styles').click();
      await condition.fill('qty > 10');
      await data.getByText('Row styles').click();
      await saved();
      table = await find();
      if (table.rowStyleWhen?.[0]?.when !== 'qty > 10' || !table.rowStyleWhen[0].style.bold)
        throw new Error(`rule: ${JSON.stringify(table.rowStyleWhen)}`);

      // A column for each month, its values from each line's sales.
      await data.getByLabel('A column for each item of a list').click();
      await saved();
      await data.getByLabel('Columns list', { exact: true }).selectOption('months');
      await data.getByLabel('Columns go after', { exact: true }).selectOption('name');
      await saved();
      table = await find();
      if (
        table.columnsFrom?.binding !== 'months' ||
        table.columnsFrom.cell[0]?.path !== 'sales.$column' ||
        table.columnsFrom.insertAfter !== 'name'
      )
        throw new Error(`columnsFrom: ${JSON.stringify(table.columnsFrom)}`);
      await page.locator('[data-page="0"] canvas').first().waitFor();
      if (
        await page
          .getByRole('alert')
          .filter({ hasText: /error|could not/i })
          .count()
      )
        throw new Error('the page did not lay out');
      if (process.env.STUDIO_SHOTS) {
        await page.screenshot({ path: join(process.env.STUDIO_SHOTS, 'table-data.png') });
      }
      await page.getByRole('link', { name: 'Back to the template' }).click();
    },
  );

  await journey(
    'arranges design items: drag with snapping, nudge, resize, multi-select, align, group, layers, lock',
    page,
    async () => {
      await page.getByRole('link', { name: 'Open editor' }).click();
      await page.waitForFunction(() => document.documentElement.dataset.editorReady === 'true');
      const [, workspaceId, templateId] =
        new URL(page.url()).pathname.match(/^\/w\/([^/]+)\/templates\/([^/]+)\/edit$/) ?? [];
      type Item = { frame: { x: number; y: number; w: number; h: number }; block: { id: string } };
      const items = () =>
        page.evaluate(
          async ([w, t]) => {
            const body = (await (await fetch(`/v1/workspaces/${w}/templates/${t}`)).json()) as {
              draft: { sections: { body: { t: string; children?: Item[] }[] }[] };
            };
            return (
              body.draft.sections[0]?.body.find((block) => block.t === 'canvas')?.children ?? []
            );
          },
          [workspaceId, templateId],
        );
      const saved = async () => {
        await page.waitForTimeout(300);
        await page.getByText('Saved', { exact: true }).waitFor({ timeout: 10_000 });
      };
      const frame = async (id: string) => {
        const found = (await items()).find((item) => item.block.id === id);
        if (!found) throw new Error(`no item ${id}`);
        return found.frame;
      };
      // The page opens fitted to the window; at 100 % a pixel of the pointer is 0.75 points.
      await page.getByRole('menuitem', { name: 'View' }).click();
      await page.getByRole('menuitem', { name: 'Actual size' }).click();
      await page.getByRole('radio', { name: 'Design' }).click();
      const before = (await items()).map((item) => item.block.id);
      await page.getByRole('tab', { name: 'Add' }).click();
      await page.getByRole('button', { name: 'Add QR code' }).click();
      await saved();
      await page.getByRole('button', { name: 'Add QR code' }).click();
      await saved();
      const [a, b] = (await items())
        .map((item) => item.block.id)
        .filter((id) => !before.includes(id));
      if (!a || !b) throw new Error('no new items');
      // b is selected; put it to the right of a.
      await page.getByLabel('X', { exact: true }).fill('150');
      await page.getByLabel('X', { exact: true }).press('Enter');
      await saved();

      // Drag a by the mouse; past the start, the selection outline moves with it.
      const outline = (id: string) => page.locator(`[data-frame="${id}"]`);
      await outline(a).scrollIntoViewIfNeeded();
      let box = await outline(a).boundingBox();
      if (!box) throw new Error('no frame');
      let start = await frame(a);
      // Alt turns snapping off, so the move is exactly the pointer's.
      await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
      await page.keyboard.down('Alt');
      await page.mouse.down();
      await page.mouse.move(box.x + box.width / 2 + 40, box.y + box.height / 2 + 7, { steps: 5 });
      await page.locator(`[data-ghost="${a}"]`).waitFor();
      await page.mouse.up();
      await page.keyboard.up('Alt');
      await saved();
      let now = await frame(a);
      if (Math.abs(now.x - start.x - 30) > 1 || Math.abs(now.y - start.y - 5.25) > 1)
        throw new Error(`drag: ${JSON.stringify([start, now])}`);

      // Snapping: dragged near the left margin, its edge lands on it, with a guide shown.
      box = await outline(a).boundingBox();
      const margin = await page.locator('[data-testid="margin-guide"]').first().boundingBox();
      if (!box || !margin) throw new Error('no frame');
      await page.mouse.move(box.x + 5, box.y + 5);
      await page.mouse.down();
      await page.mouse.move(margin.x + 8, box.y + 5, { steps: 6 });
      await page.getByTestId('snap-guide').first().waitFor();
      await page.mouse.up();
      await saved();
      box = await outline(a).boundingBox();
      if (!box || Math.abs(box.x - margin.x) > 1.5)
        throw new Error(`snap: ${box?.x} vs margin ${margin.x}`);

      // Nudge: 1 point right, 10 down with Shift; one undo step takes both back.
      start = await frame(a);
      await page.keyboard.press('ArrowRight');
      await page.keyboard.press('Shift+ArrowDown');
      await saved();
      now = await frame(a);
      if (now.x !== start.x + 1 || now.y !== start.y + 10)
        throw new Error(`nudge: ${JSON.stringify([start, now])}`);

      // Resize by the bottom right handle.
      const handle = await page.getByTestId('resize-se').boundingBox();
      if (!handle) throw new Error('no handle');
      start = await frame(a);
      await page.mouse.move(handle.x + 5, handle.y + 5);
      await page.mouse.down();
      await page.mouse.move(handle.x + 5 + 20, handle.y + 5 + 12, { steps: 4 });
      await page.mouse.up();
      await saved();
      now = await frame(a);
      if (Math.abs(now.w - start.w - 15) > 1 || Math.abs(now.h - start.h - 9) > 1)
        throw new Error(`resize: ${JSON.stringify([start, now])}`);

      // Shift+click adds b; Align top puts both at the same y.
      const other = await outline(b).boundingBox();
      if (!other) throw new Error('no frame b');
      await page.keyboard.down('Shift');
      await page.mouse.click(other.x + other.width / 2, other.y + other.height / 2);
      await page.keyboard.up('Shift');
      const arrange = page.getByRole('region', { name: 'Arrange' });
      await arrange.getByText('(2 items)').waitFor();
      await arrange.getByRole('button', { name: 'Align top', exact: true }).click();
      await saved();
      const [fa, fb] = [await frame(a), await frame(b)];
      if (fa.y !== fb.y) throw new Error(`align: ${fa.y} ${fb.y}`);
      if (process.env.STUDIO_SHOTS) {
        await page.screenshot({ path: join(process.env.STUDIO_SHOTS, 'design-tools.png') });
      }
      // Group: one item framing both; Ungroup puts them back, both still selected.
      await arrange.getByRole('button', { name: 'Group', exact: true }).click();
      await saved();
      type Group = Item & { block: { id: string; t?: string; children?: Item[] } };
      const top = (await items()) as Group[];
      const group = top.find((item) => item.block.t === 'canvas');
      const inside = group?.block.children?.map((item) => item.block.id) ?? [];
      if (!inside.includes(a) || !inside.includes(b) || top.some((item) => item.block.id === a))
        throw new Error(`group: ${JSON.stringify(top.map((item) => item.block.id))}`);
      await arrange.getByRole('button', { name: 'Ungroup', exact: true }).click();
      await saved();
      await arrange.getByText('(2 items)').waitFor();
      let order = (await items()).map((item) => item.block.id);
      if (!order.includes(a) || !order.includes(b)) throw new Error('ungroup');

      // A click on one of them chooses it alone; Send to back puts it under every item.
      box = await outline(b).boundingBox();
      if (!box) throw new Error('no frame b');
      await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
      await arrange.getByText('(2 items)').waitFor({ state: 'detached' });
      await arrange.getByRole('button', { name: 'Send to back' }).click();
      await saved();
      order = (await items()).map((item) => item.block.id);
      if (order[0] !== b) throw new Error(`layers: ${order.join(',')}`);
      await page.keyboard.press('Delete');
      await saved();

      // Lock: the arrow keys leave it, and a click on the page passes through it.
      box = await outline(a).boundingBox();
      if (!box) throw new Error('no frame a');
      await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
      await page.getByLabel('Lock (not picked or moved on the page)').click();
      await saved();
      start = await frame(a);
      await page.keyboard.press('ArrowRight');
      await page.waitForTimeout(400);
      now = await frame(a);
      if (now.x !== start.x) throw new Error('a locked item moved');
      await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
      await page.getByText('Select a block on the page or in the outline').waitFor();
      const left = (await items()).map((item) => item.block.id);
      if (left.includes(b) || !left.includes(a)) throw new Error('delete or lock');
      await page.getByRole('radio', { name: 'Document' }).click();
      await page.getByRole('link', { name: 'Back to the template' }).click();
    },
  );

  await journey(
    'edits the data: sample data, schema rules, calculations, named sets; problems match the API',
    page,
    async () => {
      // A template of its own: the shared one's fields would not all be in this schema, and
      // publishing checks that every field used is in it.
      const workspaceId = new URL(page.url()).pathname.match(/^\/w\/([^/]+)/)?.[1];
      const templateId = await page.evaluate(async (w) => {
        const made = await fetch(`/v1/workspaces/${w}/templates`, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ name: 'Data rules' }),
        });
        return ((await made.json()) as { id: string }).id;
      }, workspaceId);
      await page.goto(`${origin}/w/${workspaceId}/templates/${templateId}/edit`);
      await page.waitForFunction(() => document.documentElement.dataset.editorReady === 'true');
      const saved = async () => {
        await page.waitForTimeout(300);
        await page.getByText('Saved', { exact: true }).waitFor({ timeout: 10_000 });
      };
      await page.getByRole('tab', { name: 'Data' }).click();
      const sample = {
        customer: { name: 'Ada' },
        qty: 0,
        lines: [
          { sku: 'A', price: 2.5 },
          { sku: 'A', price: 3 },
        ],
      };
      const json = page.getByLabel('Sample data JSON');
      await json.fill(JSON.stringify(sample, null, 2));
      await page.getByRole('button', { name: 'Apply sample data' }).click();
      await saved();
      const schema = page.getByRole('region', { name: 'Data schema' });
      await schema.getByRole('button', { name: 'Make from sample data' }).click();
      await schema.getByRole('listitem', { name: 'Field lines', exact: true }).waitFor();
      // Rules: qty at least 1, every sku differs, and a required field the data lacks.
      const rules = (field: string) =>
        schema
          .getByRole('listitem', { name: `Field ${field}`, exact: true })
          .locator('summary')
          .first();
      await rules('qty').click();
      await schema.getByLabel('Smallest of qty').fill('1');
      await schema.getByLabel('Smallest of qty').press('Tab');
      await rules('lines').click();
      await schema.getByLabel('Unique values in lines').selectOption('sku');
      await schema.getByRole('button', { name: 'Add field to customer' }).click();
      await schema.getByLabel('Name of customer.field').fill('email');
      await schema.getByLabel('Name of customer.field').press('Tab');
      await schema.getByLabel('customer.email is required').click();
      await saved();
      // A pattern (adr/0166): a look-ahead is explained and not saved; a full name is, and Ada fails it.
      await rules('customer.name').click();
      await schema.getByLabel('Pattern of customer.name').selectOption('__custom');
      const pattern = schema.getByLabel('Custom pattern of customer.name');
      await pattern.fill('(?=A)Ada');
      await schema.getByText(/Look-ahead and look-behind/).waitFor();
      await pattern.fill('[A-Z][a-z]+ [A-Z][a-z]+');
      await pattern.press('Tab');
      await saved();
      const trial = schema.getByLabel('Try a value for customer.name');
      await trial.fill('Ada');
      await schema.getByText('Does not match the pattern.').waitFor();
      await trial.fill('Ada Lovelace');
      await schema.getByText('Matches.', { exact: true }).waitFor();
      // A preset: the email address preset on the new email field.
      await rules('customer.email').click();
      await schema.getByLabel('Pattern of customer.email').selectOption('email');
      await saved();
      if (process.env.STUDIO_SHOTS) {
        await page.screenshot({ path: join(process.env.STUDIO_SHOTS, 'data-pattern.png') });
      }
      await axeOn(page, '[aria-label="Data schema"]', 'data schema with a pattern');
      const studio = (
        await page
          .getByTestId('data-problems')
          .locator('li')
          .evaluateAll((items) =>
            items.map(
              (item) => `${item.getAttribute('data-path')} ${item.getAttribute('data-code')}`,
            ),
          )
      ).sort();
      if (studio.length !== 4 || !studio.includes('customer.name data.pattern'))
        throw new Error(`studio problems: ${studio.join('; ')}`);

      // The same data checked by the API, on the published draft, finds the same problems.
      const api = await page.evaluate(
        async ([w, t, data]) => {
          const base = `/v1/workspaces/${w}/templates/${t}`;
          const published = await fetch(`${base}/publish`, { method: 'POST' });
          const publishedText = await published.clone().text();
          const { number } = (await published.json()) as { number: number };
          const checked = await fetch(`${base}/validate`, {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ version: number, data }),
          });
          const body = (await checked.json()) as { errors?: { path?: string; code: string }[] };
          if (!body.errors) return [`publish ${published.status} ${publishedText}`];
          return body.errors.map((e) => `${e.path} ${e.code}`).sort();
        },
        [workspaceId, templateId, sample] as const,
      );
      if (JSON.stringify(api) !== JSON.stringify(studio))
        throw new Error(`studio ${studio.join('; ')} vs api ${api.join('; ')}`);

      // Fixing the data clears them.
      await json.fill(
        JSON.stringify({
          ...sample,
          qty: 2,
          customer: { name: 'Ada Lovelace', email: 'ada@example.com' },
          lines: [sample.lines[0], { sku: 'B', price: 3 }],
        }),
      );
      await page.getByRole('button', { name: 'Apply sample data' }).click();
      await page.getByTestId('data-ok').waitFor();

      // A calculation and its value on the sample data.
      const calc = page.getByRole('region', { name: 'Calculations' });
      await calc.getByLabel('New calculation name').fill('total');
      await calc.getByLabel('New calculation expression').fill('sum(lines, price) * qty');
      await calc.getByRole('button', { name: 'Add calculation' }).click();
      await saved();
      const value = await calc.getByTestId('value-total').textContent();
      if (value?.trim() !== '= 11') throw new Error(`calculation: ${value}`);

      // A named set: made from the data shown, edited on its own, previewed, and checked with the rest.
      await page.getByRole('button', { name: 'New set' }).click();
      await saved();
      await page.getByLabel('Set name').fill('Big order');
      await page.getByLabel('Set name').press('Tab');
      await json.fill(
        JSON.stringify({
          customer: { name: 'Bo Ek', email: 'bo@example.com' },
          qty: 100,
          lines: [{ sku: 'Z', price: 1 }],
        }),
      );
      await page.getByRole('button', { name: 'Apply sample data' }).click();
      await saved();
      await calc.getByTestId('value-total').filter({ hasText: '= 100' }).waitFor();
      await page.getByRole('button', { name: 'New set' }).click();
      await saved();
      await json.fill(JSON.stringify({ customer: { name: 'No email' }, qty: 0, lines: [] }));
      await page.getByRole('button', { name: 'Apply sample data' }).click();
      await saved();
      await page.getByRole('button', { name: 'Check every set' }).click();
      const results = page.getByTestId('set-results');
      await results.waitFor();
      const rows = await results.locator('tr').allTextContents();
      if (
        rows.length !== 3 ||
        !/Default sample.*page/.test(rows[0] ?? '') ||
        !/Big order.*page/.test(rows[1] ?? '') ||
        !/problem/.test(rows[2] ?? '')
      )
        throw new Error(`set results: ${rows.join(' | ')}`);
      // Back to the default sample.
      await page.getByLabel('Preview with').selectOption('');
      await calc.getByTestId('value-total').filter({ hasText: '= 11' }).waitFor();
      const sets = await page.evaluate(
        async ([w, t]) =>
          (
            (await (await fetch(`/v1/workspaces/${w}/templates/${t}`)).json()) as {
              draft: { sampleSets?: { name: string }[] };
            }
          ).draft.sampleSets?.map((set) => set.name) ?? [],
        [workspaceId, templateId] as const,
      );
      if (sets.join(',') !== 'Big order,Set 2') throw new Error(`saved sets: ${sets.join(',')}`);
      if (process.env.STUDIO_SHOTS) {
        await page.screenshot({ path: join(process.env.STUDIO_SHOTS, 'data-panel.png') });
      }
      await page.getByRole('link', { name: 'Back to the template' }).click();
    },
  );

  await journey(
    'builds a formula with the structural editor: keys, palette, matrix tools, undo, paste, MathML',
    page,
    async () => {
      const workspaceId = new URL(page.url()).pathname.match(/^\/w\/([^/]+)/)?.[1];
      const templateId = await page.evaluate(async (w) => {
        const made = await fetch(`/v1/workspaces/${w}/templates`, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ name: 'Formulas' }),
        });
        return ((await made.json()) as { id: string }).id;
      }, workspaceId);
      await page.goto(`${origin}/w/${workspaceId}/templates/${templateId}/edit`);
      await page.waitForFunction(() => document.documentElement.dataset.editorReady === 'true');
      const saved = async () => {
        await page.waitForTimeout(300);
        await page.getByText('Saved', { exact: true }).waitFor({ timeout: 10_000 });
      };
      const formulas = () =>
        page.evaluate(
          async ([w, t]) => {
            type Body = { runs?: { r: string; latex?: string }[] }[];
            const response = await fetch(`/v1/workspaces/${w}/templates/${t}`);
            const body = (await response.json()) as { draft: { sections: { body: Body }[] } };
            return (body.draft.sections[0]?.body ?? []).flatMap((block) =>
              (block.runs ?? []).filter((run) => run.r === 'formula').map((run) => run.latex),
            );
          },
          [workspaceId, templateId] as const,
        );
      // A blank template: a text block first, then a formula typed into it.
      await page.getByRole('button', { name: 'Add Text' }).click();
      await saved();
      const guide = await page
        .locator('[data-page="0"] [data-testid="margin-guide"]')
        .boundingBox();
      if (!guide) throw new Error('no margin guide');
      await page.mouse.click(guide.x + 8, guide.y + 10);
      await page.getByTestId('caret').waitFor();
      const input = page.getByTestId('text-input');
      await input.press('End');
      await input.press('Enter');
      await page.keyboard.type('/formula');
      await input.press('Enter');
      const editor = page.locator('[data-formula-editor]');
      const sheet = editor.getByRole('textbox', { name: 'Formula' });
      await sheet.waitFor();
      await editor.locator('[data-formula-caret]').waitFor();
      const status = editor.locator('[data-formula-status]');
      const expectStatus = (text: string) =>
        status.filter({ hasText: text }).waitFor({ timeout: 5_000 });
      // / makes a fraction of what is before the caret and moves to the denominator.
      await page.keyboard.type('1/');
      await expectStatus('Fraction, denominator');
      await editor.locator('[data-placeholder]').first().waitFor();
      await page.keyboard.type('2');
      await page.keyboard.press('Tab');
      await expectStatus('Formula');
      // Palette: an accent from its tab.
      await editor.getByRole('tab', { name: 'Accents' }).click();
      await editor.getByRole('button', { name: 'Vector (\\vec)' }).click();
      await expectStatus('Accent');
      await page.keyboard.type('v');
      await page.keyboard.press('Tab');
      await page.keyboard.type('+');
      // The matrix size picker, then the matrix toolbar.
      await editor.getByRole('tab', { name: 'Structures' }).click();
      await editor.getByRole('button', { name: 'Matrix: choose rows and columns' }).click();
      await editor.getByRole('button', { name: '2 rows × 3 columns' }).click();
      const tools = editor.getByRole('toolbar', { name: 'Matrix tools' });
      await tools.getByText('Matrix 2 × 3').waitFor();
      await expectStatus('Matrix 2 × 3, row 1, column 1');
      await page.keyboard.type('a');
      await page.keyboard.press('Tab');
      await page.keyboard.type('b');
      await tools.getByRole('button', { name: 'Row below' }).click();
      await tools.getByText('Matrix 3 × 3').waitFor();
      await expectStatus('row 2, column 2');
      await tools.getByRole('button', { name: 'Determinant' }).click();
      await tools.getByRole('button', { name: 'Delete row' }).click();
      await tools.getByText('Matrix 2 × 3').waitFor();
      // Undo and redo, by keyboard; the sheet keeps the focus after toolbar clicks.
      await page.keyboard.press('Control+z');
      await tools.getByText('Matrix 3 × 3').waitFor();
      await page.keyboard.press('Control+y');
      await tools.getByText('Matrix 2 × 3').waitFor();
      await page.keyboard.press('Escape');
      await expectStatus('Formula');
      if (await tools.isVisible()) throw new Error('matrix tools after leaving the matrix');
      // A \command, then pasted LaTeX.
      await page.keyboard.type('\\alp');
      await expectStatus('Typing a command: \\alp');
      await page.keyboard.type('ha ');
      await page.evaluate(() => navigator.clipboard.writeText('$\\sqrt{2}$'));
      await page.keyboard.press('Control+v');
      // MathML as Word copies it (plain text with the mml prefix) is read by the HTML importer.
      await page.evaluate(() =>
        navigator.clipboard.writeText(
          '<mml:math xmlns:mml="http://www.w3.org/1998/Math/MathML"><mml:mfrac><mml:mi>a</mml:mi><mml:mi>b</mml:mi></mml:mfrac></mml:math>',
        ),
      );
      await page.keyboard.press('Control+v');
      await page.waitForFunction(
        () =>
          (document.querySelector('[data-formula-mathml]')?.innerHTML.match(/<mfrac>/g) ?? [])
            .length === 2,
      );
      // Keystroke to screen in the formula editor: reported, as for text.
      await page.evaluate(() => performance.clearMarks('pageloom:formula.keystroke'));
      await page.keyboard.type('+x+y+z', { delay: 90 });
      for (let i = 0; i < 6; i++) await page.keyboard.press('Backspace', { delay: 90 });
      const formulaKeys = await page.evaluate(() =>
        performance
          .getEntriesByName('pageloom:formula.keystroke')
          .map((entry) => Math.round((entry as PerformanceMark).detail.ms)),
      );
      console.log(
        `formula keystroke to screen, ms: ${formulaKeys.sort((a, b) => a - b).join(' ')}`,
      );
      // The MathML mirror and the spoken slot follow the tree.
      await page.waitForFunction(() => {
        const mirror = document.querySelector('[data-formula-mathml]')?.innerHTML ?? '';
        return mirror.includes('<mfrac>') && mirror.includes('<msqrt>');
      });
      const box = await editor.locator('[data-formula-canvas]').boundingBox();
      if (!box || box.width < 100) throw new Error(`formula drawing: ${JSON.stringify(box)}`);
      if (process.env.STUDIO_SHOTS) {
        await editor.screenshot({ path: join(process.env.STUDIO_SHOTS, 'formula-editor.png') });
      }
      // axe on the whole editor.
      await page.addScriptTag({ path: axePath });
      const violations = await page.evaluate(async () => {
        const axe = (
          window as unknown as {
            axe: {
              run: (
                c: unknown,
                o: unknown,
              ) => Promise<{ violations: { id: string; nodes: { target: string[] }[] }[] }>;
            };
          }
        ).axe;
        const result = await axe.run(
          { include: [['[data-formula-editor]']] },
          { runOnly: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'] },
        );
        return result.violations.map(
          (v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`,
        );
      });
      if (violations.length > 0) throw new Error(`axe: ${violations.join(' | ')}`);
      await sheet.focus();
      await page.keyboard.press('Enter');
      await saved();
      const [latex] = await formulas();
      const expected =
        '\\frac{1}{2}\\vec{v}+\\begin{vmatrix} a & b & {} \\\\ {} & {} & {} \\end{vmatrix}\\alpha\\sqrt{2}\\frac{a}{b}';
      if (latex !== expected) throw new Error(`formula: ${latex}`);
      // Chemistry: the caret steps over tokens, the palette and the periodic table insert source.
      await input.press('End');
      await input.press('Enter');
      await page.keyboard.type('/formula');
      await input.press('Enter');
      await sheet.waitFor();
      await editor.getByRole('radio', { name: 'Chemistry' }).click();
      const chem = editor.getByRole('textbox', { name: 'Chemistry' });
      await chem.waitFor();
      await page.keyboard.type('2H2 + O2');
      await editor.getByRole('button', { name: /Arrow with conditions/ }).click();
      await page.keyboard.type('2H2O');
      const caretAt = () => chem.evaluate((el) => (el as HTMLInputElement).selectionStart);
      for (let i = 0; i < 4; i++) await page.keyboard.press('ArrowLeft');
      const afterArrow = await chem.evaluate((el) =>
        (el as HTMLInputElement).value.indexOf('2H2O'),
      );
      if ((await caretAt()) !== afterArrow) throw new Error(`chem caret ${await caretAt()}`);
      await page.keyboard.press('ArrowLeft');
      await page.keyboard.press('ArrowLeft');
      const arrowAt = await chem.evaluate((el) => (el as HTMLInputElement).value.indexOf('->'));
      if ((await caretAt()) !== arrowAt) throw new Error(`chem arrow step ${await caretAt()}`);
      await page.keyboard.press('End');
      await editor.getByRole('tab', { name: 'Elements' }).click();
      await editor.getByRole('button', { name: 'Fe, 26' }).click();
      await editor.getByRole('tab', { name: 'States' }).click();
      await editor.getByRole('button', { name: '(s), Solid' }).click();
      await editor.locator('[data-chem-preview] img').waitFor();
      await editor
        .locator('[data-formula-status]')
        .filter({ hasText: 'Chemistry formula' })
        .waitFor();
      if (process.env.STUDIO_SHOTS) {
        await editor.screenshot({ path: join(process.env.STUDIO_SHOTS, 'chemistry-editor.png') });
      }
      await chem.press('Enter');
      await saved();
      const chemistry = await page.evaluate(
        async ([w, t]) => {
          const response = await fetch(`/v1/workspaces/${w}/templates/${t}`);
          const body = (await response.json()) as {
            draft: {
              sections: { body: { runs?: { r: string; mode?: string; latex?: string }[] }[] }[];
            };
          };
          return body.draft.sections[0]?.body
            .flatMap((b) => b.runs ?? [])
            .find((r) => r.r === 'formula' && r.mode === 'chem')?.latex;
        },
        [workspaceId, templateId] as const,
      );
      if (chemistry !== '2H2 + O2 ->[\\Delta][Pt] 2H2OFe(s)')
        throw new Error(`chemistry: ${chemistry}`);
      // A formula block: the properties panel opens the same editor in a dialog.
      await page.getByRole('tab', { name: 'Add' }).click();
      await page.getByRole('button', { name: 'Add Formula' }).click();
      await saved();
      await page.getByRole('tab', { name: 'Properties' }).click();
      await page.getByRole('button', { name: 'Edit formula' }).click();
      const dialog = page.getByRole('dialog', { name: 'Edit formula' });
      await dialog.getByRole('textbox', { name: 'Formula' }).waitFor();
      await dialog.locator('[data-formula-caret]').waitFor();
      await page.keyboard.type('+d');
      await page.keyboard.press('Enter');
      await dialog.waitFor({ state: 'detached' });
      await saved();
      const block = await page.evaluate(
        async ([w, t]) => {
          const response = await fetch(`/v1/workspaces/${w}/templates/${t}`);
          const body = (await response.json()) as {
            draft: { sections: { body: { t: string; latex?: string }[] }[] };
          };
          return body.draft.sections[0]?.body.find((b) => b.t === 'formula')?.latex;
        },
        [workspaceId, templateId] as const,
      );
      if (block !== 'a^2+b^2=c^2+d') throw new Error(`formula block: ${block}`);
      await page.getByRole('link', { name: 'Back to the template' }).click();
    },
  );

  await journey(
    'keeps pictures in the asset library: uploads, searches, inserts, replaces and deletes',
    page,
    async () => {
      const workspaceId = new URL(page.url()).pathname.match(/^\/w\/([^/]+)/)?.[1];
      const templateId = await page.evaluate(async (w) => {
        const made = await fetch(`/v1/workspaces/${w}/templates`, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ name: 'Pictures' }),
        });
        return ((await made.json()) as { id: string }).id;
      }, workspaceId);
      await page.goto(`${origin}/w/${workspaceId}/templates/${templateId}/edit`);
      await page.waitForFunction(() => document.documentElement.dataset.editorReady === 'true');
      const saved = async () => {
        await page.waitForTimeout(300);
        await page.getByText('Saved', { exact: true }).waitFor({ timeout: 10_000 });
      };
      type Picture = { t: string; block?: Picture; source?: { kind: string; assetId: string } };
      const draftPictures = () =>
        page.evaluate(
          async ([w, t]) => {
            const response = await fetch(`/v1/workspaces/${w}/templates/${t}`);
            const body = (await response.json()) as {
              draft: { sections: { body: (Picture & { children?: Picture[] })[] }[] };
            };
            return (body.draft.sections[0]?.body ?? []).flatMap((block) =>
              block.t === 'image'
                ? [block.source?.assetId]
                : (block.children ?? [])
                    .filter((item) => item.block?.t === 'image')
                    .map((item) => `canvas:${item.block?.source?.assetId}`),
            );
          },
          [workspaceId, templateId] as const,
        );
      const assetId = (name: string) =>
        page.evaluate(
          async ([w, n]) => {
            const response = await fetch(`/v1/workspaces/${w}/assets?q=${encodeURIComponent(n)}`);
            return ((await response.json()) as { assets: { id: string }[] }).assets[0]?.id;
          },
          [workspaceId, name] as const,
        );
      await page.getByRole('button', { name: 'Add Text' }).click();
      await saved();
      // The Add panel's Image opens the library.
      await page.getByRole('button', { name: 'Add Image' }).click();
      const library = page.getByRole('region', { name: 'Asset library' });
      await library.waitFor();
      await page.getByTestId('asset-files').setInputFiles([
        {
          name: 'logo.png',
          mimeType: 'image/png',
          buffer: readFileSync(join(root, 'tests/golden/image-blocks/assets/logo.png')),
        },
        {
          name: 'photo.jpg',
          mimeType: 'image/jpeg',
          buffer: readFileSync(join(root, 'tests/golden/image-blocks/assets/photo.jpg')),
        },
      ]);
      await library.getByRole('button', { name: 'Insert logo.png' }).waitFor();
      await library.getByRole('button', { name: 'Insert photo.jpg' }).waitFor();
      await page.waitForFunction(() =>
        [...document.querySelectorAll<HTMLImageElement>('[aria-label="Pictures"] img')].every(
          (img) => img.complete && img.naturalWidth > 0,
        ),
      );
      await axeOn(page, '[aria-label="Asset library"]', 'asset library');
      // Search narrows the list.
      await library.getByLabel('Search assets').fill('logo');
      await library
        .getByRole('button', { name: 'Insert photo.jpg' })
        .waitFor({ state: 'detached' });
      await library.getByLabel('Search assets').fill('');
      await library.getByRole('button', { name: 'Insert photo.jpg' }).waitFor();
      // A click puts the picture at the caret.
      const guide = await page
        .locator('[data-page="0"] [data-testid="margin-guide"]')
        .boundingBox();
      if (!guide) throw new Error('no margin guide');
      await page.mouse.click(guide.x + 8, guide.y + 10);
      await page.getByTestId('caret').waitFor();
      await page.getByTestId('text-input').press('End');
      await library.getByRole('button', { name: 'Insert logo.png' }).click();
      await page.getByTestId('picture-frame').waitFor();
      await saved();
      const logo = await assetId('logo');
      const photo = await assetId('photo');
      let found = await draftPictures();
      if (JSON.stringify(found) !== JSON.stringify([logo]))
        throw new Error(`inserted: ${JSON.stringify(found)} (logo ${logo})`);
      await library.locator(`[data-asset="${logo}"]`).getByText('Used').waitFor();
      // The selected picture is replaced from another picture's menu.
      await library.getByRole('button', { name: 'More for photo.jpg' }).click();
      await page.getByRole('menuitem', { name: 'Replace the selected picture' }).click();
      await saved();
      found = await draftPictures();
      if (JSON.stringify(found) !== JSON.stringify([photo]))
        throw new Error(`replaced: ${JSON.stringify(found)}`);
      // Delete asks first, then the picture leaves the library.
      await library.getByRole('button', { name: 'More for logo.png' }).click();
      await page.getByRole('menuitem', { name: 'Delete…' }).click();
      const dialog = page.getByRole('dialog', { name: 'Delete logo.png?' });
      await dialog.getByRole('button', { name: 'Delete' }).click();
      await dialog.waitFor({ state: 'detached' });
      await library.getByRole('button', { name: 'Insert logo.png' }).waitFor({ state: 'detached' });
      // In design mode a picture goes on the canvas at its own proportions.
      await page.getByRole('radio', { name: 'Design' }).click();
      await page.getByRole('tab', { name: 'Add' }).click();
      await page.getByRole('button', { name: 'Add a design canvas' }).click();
      await saved();
      await page.getByRole('tab', { name: 'Assets' }).click();
      await library.getByRole('button', { name: 'Insert photo.jpg' }).click();
      await saved();
      found = await draftPictures();
      if (!found.includes(`canvas:${photo}`))
        throw new Error(`on canvas: ${JSON.stringify(found)}`);
      if (process.env.STUDIO_SHOTS) {
        await page.screenshot({ path: join(process.env.STUDIO_SHOTS, 'asset-library.png') });
      }
      await page.getByRole('link', { name: 'Back to the template' }).click();
    },
  );

  await journey(
    "pastes a picture's link: Save a copy, Keep it linked, and a web page's link as text",
    page,
    async () => {
      const workspaceId = new URL(page.url()).pathname.match(/^\/w\/([^/]+)/)?.[1];
      const templateId = await page.evaluate(async (w) => {
        const made = await fetch(`/v1/workspaces/${w}/templates`, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ name: 'Picture links' }),
        });
        return ((await made.json()) as { id: string }).id;
      }, workspaceId);
      await page.goto(`${origin}/w/${workspaceId}/templates/${templateId}/edit`);
      await page.waitForFunction(() => document.documentElement.dataset.editorReady === 'true');
      const saved = async () => {
        await page.waitForTimeout(300);
        await page.getByText('Saved', { exact: true }).waitFor({ timeout: 10_000 });
      };
      const draftText = () =>
        page.evaluate(
          async ([w, t]) =>
            JSON.stringify(await (await fetch(`/v1/workspaces/${w}/templates/${t}`)).json()),
          [workspaceId, templateId] as const,
        );
      await page.getByRole('button', { name: 'Add Text' }).click();
      await saved();
      const input = page.getByTestId('text-input');
      const pasteLink = async (link: string) => {
        await input.evaluate((element, value) => {
          const transfer = new DataTransfer();
          transfer.setData('text/plain', value);
          element.dispatchEvent(
            new ClipboardEvent('paste', {
              clipboardData: transfer,
              bubbles: true,
              cancelable: true,
            }),
          );
        }, link);
      };
      const toEnd = async () => {
        const guide = await page
          .locator('[data-page="0"] [data-testid="margin-guide"]')
          .boundingBox();
        if (!guide) throw new Error('no margin guide');
        await page.mouse.click(guide.x + 8, guide.y + 10);
        await page.getByTestId('caret').waitFor();
        await input.press('Control+End');
      };
      // Save a copy (the default) imports it into the library once.
      await toEnd();
      await pasteLink(`http://127.0.0.1:${fontPort}/pictures/photo.jpg`);
      let ask = page.getByRole('dialog', { name: 'Paste a picture link' });
      await ask.waitFor();
      await axeOn(page, '[role="dialog"]', 'paste a picture link');
      await ask.getByRole('button', { name: 'Save a copy' }).click();
      await ask.waitFor({ state: 'detached' });
      await page.getByTestId('picture-frame').waitFor();
      await saved();
      // The copy is in the library (the same file uploaded earlier is the same asset) and in the text.
      const copied = (await draftText()).match(/\{"kind":"asset","assetId":"([^"]+)"\}/)?.[1];
      const inLibrary = await page.evaluate(
        async ([w, id]) => (await fetch(`/v1/workspaces/${w}/assets/${id}`)).ok,
        [workspaceId, copied ?? 'none'] as const,
      );
      if (!copied || !inLibrary) throw new Error(`no copy in the library: ${copied}`);
      // Keep it linked stores the link (only https links can be kept).
      const kept = 'https://127.0.0.1:9/pictures/kept.png';
      await toEnd();
      await pasteLink(kept);
      ask = page.getByRole('dialog', { name: 'Paste a picture link' });
      await ask.getByRole('button', { name: 'Keep it linked' }).click();
      await ask.waitFor({ state: 'detached' });
      await saved();
      if (!(await draftText()).includes(`{"kind":"url","url":"${kept}"}`))
        throw new Error('not kept linked');
      await page.getByRole('tab', { name: 'Properties' }).click();
      await page.getByText('Linked: fetched from its link each time a PDF is made.').waitFor();
      // A web page's link stays text, as a link.
      await toEnd();
      await pasteLink('https://example.com/about');
      await saved();
      if (!(await draftText()).includes('"link":"https://example.com/about"'))
        throw new Error('page link not pasted as a link');
      await page.getByRole('link', { name: 'Back to the template' }).click();
    },
  );

  await journey('imports HTML as a template, reads the report, and edits it', page, async () => {
    const workspaceId = new URL(page.url()).pathname.match(/^\/w\/([^/]+)/)?.[1];
    await page.goto(`${origin}/w/${workspaceId}/templates`);
    await page.getByRole('link', { name: 'Import' }).click();
    await page.getByRole('heading', { name: 'Import a template' }).waitFor();
    await page.getByLabel('Template name').fill('Imported notice');
    const logo = readFileSync(join(root, 'tests/golden/image-blocks/assets/logo.png')).toString(
      'base64',
    );
    await page
      .getByRole('textbox', { name: 'HTML', exact: true })
      .fill(
        `<h1>Invoice {{number}}</h1><img src="data:image/png;base64,${logo}" alt="Logo"><p>Dear {{customer.name}}, thanks for your order.</p><table><tr><th>Item</th><th>Price</th></tr><tr><td>Pens</td><td>4</td></tr></table>`,
      );
    await page.getByLabel('CSS (optional)').fill('h1 { color: #1155cc; animation: spin 1s; }');
    await axeOn(page, 'main', 'import screen');
    await page.getByRole('button', { name: 'Import', exact: true }).click();
    await page.getByRole('heading', { name: '“Imported notice” is ready to edit' }).waitFor();
    await page.getByText(/1 picture was added to the asset library/).waitFor();
    await axeOn(page, 'main', 'import report');
    await page.getByRole('link', { name: 'Open in the editor' }).click();
    await page.waitForFunction(() => document.documentElement.dataset.editorReady === 'true');
    const templateId = new URL(page.url()).pathname.match(/templates\/([^/]+)\/edit$/)?.[1];
    const draftText = () =>
      page.evaluate(
        async ([w, t]) =>
          JSON.stringify(await (await fetch(`/v1/workspaces/${w}/templates/${t}`)).json()),
        [workspaceId, templateId] as const,
      );
    const imported = await draftText();
    if (!imported.includes('"path":"customer.name"'))
      throw new Error('the placeholder is not a field');
    // Every block is editable: type at the end of the document.
    const guide = await page.locator('[data-page="0"] [data-testid="margin-guide"]').boundingBox();
    if (!guide) throw new Error('no margin guide');
    await page.mouse.click(guide.x + 8, guide.y + 10);
    await page.getByTestId('caret').waitFor();
    const input = page.getByTestId('text-input');
    await input.press('Home');
    await page.keyboard.type('Draft: ');
    await page.waitForTimeout(300);
    await page.getByText('Saved', { exact: true }).waitFor({ timeout: 10_000 });
    if (!(await draftText()).includes('Draft: '))
      throw new Error('the imported text could not be edited');
    if (process.env.STUDIO_SHOTS) {
      await page.screenshot({ path: join(process.env.STUDIO_SHOTS, 'imported.png') });
    }
    await page.getByRole('link', { name: 'Back to the template' }).click();
  });

  await journey('finds templates by folder, tag and name, and renames one', page, async () => {
    await page.goto(origin);
    await page.waitForURL('**/w/*/templates');
    await page.getByRole('link', { name: 'Templates' }).first().click();
    await page.getByRole('button', { name: 'New template' }).click();
    await page.getByLabel('Name', { exact: true }).fill('Offer letter');
    await page.getByLabel('Folder', { exact: true }).fill('HR');
    await page.getByRole('button', { name: 'Create' }).click();
    await page.waitForURL('**/templates/*');
    await page.getByRole('link', { name: 'Templates' }).first().click();
    const rows = page.getByRole('list', { name: 'Templates' }).getByRole('listitem');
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
    // Each card draws its template's first page; the same templates also show as a list.
    await page.locator('canvas[data-ready]').first().waitFor();
    await page.getByRole('button', { name: 'Show as a list' }).click();
    await page.locator('tbody tr', { hasText: 'Offer letter 2027' }).waitFor();
    await page.getByRole('button', { name: 'Show as cards' }).click();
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

  await journey(
    'checks the design: problems listed with fixes, markers, rules and a refused publish',
    page,
    async () => {
      const [, workspaceId] = new URL(page.url()).pathname.match(/^\/w\/([^/]+)/) ?? [];
      // A fresh template with pale and tiny text, made through the API.
      const templateId = await page.evaluate(async (w) => {
        const base = `/v1/workspaces/${w}/templates`;
        const created = await fetch(base, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ name: 'Design check sample' }),
        });
        const made = (await created.json()) as {
          id: string;
          draft: { sections: { body: unknown[] }[] };
          draftRevision: number;
        };
        const section = made.draft.sections[0] as { body: unknown[] };
        section.body = [
          {
            id: 'pale',
            t: 'paragraph',
            runs: [{ r: 'text', text: 'Hard to read', marks: { color: '#CCCCCC' } }],
          },
          {
            id: 'tiny',
            t: 'paragraph',
            runs: [{ r: 'text', text: 'Small print', marks: { size: 5 } }],
          },
        ];
        const saved = await fetch(`${base}/${made.id}/draft`, {
          method: 'PUT',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ template: made.draft, revision: made.draftRevision }),
        });
        if (!saved.ok) throw new Error(`seed: ${saved.status} ${await saved.text()}`);
        return made.id;
      }, workspaceId as string);
      await page.goto(`${origin}/w/${workspaceId}/templates/${templateId}/edit`);
      await page.waitForFunction(() => document.documentElement.dataset.editorReady === 'true');
      await page.getByRole('tab', { name: /^Check/ }).click();
      const contrast = page.locator('[data-design-issue="contrast"][data-severity="error"]');
      await contrast.waitFor({ timeout: 15_000 });
      await page.locator('[data-design-issue="text_size"]').waitFor();
      await expectVisible(page, /Darken the text to #[0-9A-F]{6}/);
      await expectVisible(page, '1 error stops publishing. 1 warning.');
      // Subtle markers on the page, which the switch hides.
      await page.locator('[data-design-marker="contrast"]').waitFor();
      await page.getByLabel('Show markers on the pages').click();
      await page.locator('[data-design-marker]').first().waitFor({ state: 'detached' });
      await page.getByLabel('Show markers on the pages').click();
      // Picking a problem selects its block and keeps the list in view.
      await contrast.getByRole('button').click();
      await page.locator('[data-selected="pale"]').waitFor();
      await page.getByRole('tab', { name: /^Check/, selected: true }).waitFor();
      await axeOn(page, '[aria-label="Design check"]', 'the Check panel');
      // The workspace's owner turns a rule off and on again.
      await page.getByText('Rules for this workspace').click();
      await page.getByLabel('Text size', { exact: true }).click();
      await page
        .locator('[data-design-issue="text_size"]')
        .waitFor({ state: 'detached', timeout: 15_000 });
      await page.getByLabel('Text size', { exact: true }).click();
      await page.locator('[data-design-issue="text_size"]').waitFor({ timeout: 15_000 });
      if (process.env.STUDIO_SHOTS) {
        await page.screenshot({ path: join(process.env.STUDIO_SHOTS, 'design-check.png') });
      }
      // The design error stops publishing, and the template page says why.
      await page.getByRole('link', { name: 'Back to the template' }).click();
      await page.getByRole('button', { name: 'Publish draft' }).click();
      await page.getByRole('button', { name: /^Publish version \d+$/ }).click();
      await page.getByTestId('publish-problems').waitFor();
      await expectVisible(page, /Text contrast is 1\.6:1/);
      await expectVisible(page, 'The Check panel in the editor shows where each one is.');
      await page.goto(`${origin}/w/${workspaceId}/templates`);
    },
  );

  await journey(
    'publishes with regression diffs: changed pages drawn, breaking schema changes need a tick',
    page,
    async () => {
      // A template of its own, published once through the API, then changed in its draft.
      const workspaceId = new URL(page.url()).pathname.match(/^\/w\/([^/]+)/)?.[1] as string;
      const fonts = [{ id: 'body', family: 'Noto Sans', source: 'builtin' }];
      const body = (title: string, extra: unknown[] = []) => [
        { t: 'heading', id: 'h', level: 1, runs: [{ r: 'text', text: title }] },
        { t: 'paragraph', id: 'p', runs: [{ r: 'field', path: 'number' }] },
        ...extra,
      ];
      const lines = Array.from({ length: 70 }, (_, i) => ({
        t: 'paragraph',
        id: `l${i}`,
        runs: [
          { r: 'text', text: `Term ${i + 1} of the agreement, which makes the document long.` },
        ],
      }));
      const doc = (title: string, schema: unknown, sampleData: unknown, extra: unknown[] = []) => ({
        formatVersion: 2,
        fonts,
        sections: [
          {
            id: 's',
            page: { size: 'A4', margins: { top: 57, right: 57, bottom: 57, left: 57 } },
            body: body(title, extra),
          },
        ],
        dataSchema: schema,
        sampleData,
      });
      const v1 = doc(
        'Offer',
        { type: 'object', required: ['number'], properties: { number: { type: 'string' } } },
        { number: 'Q-1' },
      );
      const v2 = doc(
        'Revised offer',
        {
          type: 'object',
          required: ['number', 'due'],
          properties: { number: { type: 'string' }, due: { type: 'string', format: 'date' } },
        },
        { number: 'Q-1', due: '2027-01-31' },
        lines,
      );
      const templateId = await page.evaluate(
        async ([w, first, next]) => {
          const call = async (path: string, method: string, json?: unknown) => {
            const response = await fetch(`/v1/workspaces/${w}/templates${path}`, {
              method,
              headers: { 'content-type': 'application/json' },
              ...(json !== undefined && { body: JSON.stringify(json) }),
            });
            if (!response.ok) throw new Error(`${method} ${path}: ${await response.text()}`);
            return response.json();
          };
          const made = await call('', 'POST', { name: 'Regression quote', template: first });
          await call(`/${made.id}/publish`, 'POST');
          await call(`/${made.id}/draft`, 'PUT', { template: next, revision: made.draftRevision });
          return made.id as string;
        },
        [workspaceId, v1, v2] as const,
      );
      await page.goto(`${origin}/w/${workspaceId}/templates/${templateId}`);
      await page.getByRole('button', { name: 'Publish draft' }).click();
      const dialog = page.getByRole('dialog', { name: 'Publish version 2' });
      await dialog
        .getByText('Compared with version 1: 1 of 1 data set changes.')
        .waitFor({ timeout: 20_000 });
      await dialog.getByText('1 page → 2 pages; pages 1 and 2 change').waitFor();
      const schema = dialog.getByTestId('schema-changes');
      await schema.getByText('"due" was added and is required.').waitFor();
      await schema.getByText('Breaking').waitFor();
      const publish = dialog.getByRole('button', { name: 'Publish version 2' });
      if (await publish.isEnabled()) throw new Error('publish enabled before the tick');

      // The changed pages drawn by the studio's engine, side by side and as differences.
      await dialog.getByRole('button', { name: 'Show the pages' }).click();
      await dialog.getByRole('img', { name: 'Page 1, published' }).waitFor({ timeout: 20_000 });
      await dialog.getByRole('img', { name: 'Page 1, draft' }).waitFor();
      await dialog.getByText('No page 2').waitFor();
      await dialog.getByText(/^ · \d+(\.\d+)?% of the page differs$/).waitFor();
      const inked = await dialog
        .getByRole('img', { name: 'Page 1, draft' })
        .evaluate((canvas: HTMLCanvasElement) => {
          const context = canvas.getContext('2d') as CanvasRenderingContext2D;
          const { data } = context.getImageData(0, 0, canvas.width, canvas.height);
          let dark = 0;
          for (let i = 0; i < data.length; i += 4) if ((data[i] ?? 255) < 128) dark++;
          return dark;
        });
      if (inked === 0) throw new Error('the draft page is blank');
      await dialog.getByRole('radio', { name: 'Differences' }).check();
      const marked = await dialog
        .getByRole('img', { name: /^Page 1: the draft with the differences marked/ })
        .evaluate((canvas: HTMLCanvasElement) => {
          const context = canvas.getContext('2d') as CanvasRenderingContext2D;
          const { data } = context.getImageData(0, 0, canvas.width, canvas.height);
          let red = 0;
          for (let i = 0; i < data.length; i += 4)
            if (data[i] === 225 && data[i + 1] === 29 && data[i + 2] === 72) red++;
          return red;
        });
      if (marked === 0) throw new Error('no differences marked');
      if (process.env.STUDIO_SHOTS) {
        await page.screenshot({ path: join(process.env.STUDIO_SHOTS, 'publish-regression.png') });
      }
      await axeOn(page, '[role="dialog"]', 'publish dialog');

      await dialog.getByRole('checkbox').click();
      await publish.click();
      await expectVisible(page, 'Published version 2.');

      // The editor publishes too, once the draft is saved: nothing changed since version 2.
      await page.getByRole('link', { name: 'Open editor' }).click();
      await page.waitForFunction(() => document.documentElement.dataset.editorReady === 'true');
      await page.getByRole('button', { name: 'Publish', exact: true }).click();
      const again = page.getByRole('dialog', { name: 'Publish version 3' });
      await again.getByText('Compared with version 2: no changes in 1 data set.').waitFor({
        timeout: 20_000,
      });
      await again.getByRole('button', { name: 'Publish version 3' }).click();
      await page.getByTestId('published-version').getByText('Version 3 published').waitFor();
      await page.goto(`${origin}/w/${workspaceId}/templates`);
    },
  );

  await journey(
    'starts from the invoice starter and publishes it in under five minutes',
    page,
    async () => {
      const started = Date.now();
      await page.getByRole('button', { name: 'New template' }).click();
      const dialog = page.getByRole('dialog', { name: 'New template' });
      const starter = dialog.getByRole('radio', { name: 'Invoice', exact: true });
      await starter.waitFor();
      // Every starter's first page is drawn by the studio's engine.
      for (const id of ['invoice', 'quote', 'receipt', 'letter', 'certificate', 'packing-slip']) {
        await dialog.locator(`[data-testid="starter-page-${id}"][data-ready]`).waitFor({
          timeout: 20_000,
        });
      }
      const inked = await dialog
        .getByTestId('starter-page-invoice')
        .evaluate((canvas: HTMLCanvasElement) => {
          const context = canvas.getContext('2d') as CanvasRenderingContext2D;
          const { data } = context.getImageData(0, 0, canvas.width, canvas.height);
          let dark = 0;
          for (let i = 0; i < data.length; i += 4) if ((data[i] ?? 255) < 128) dark++;
          return dark;
        });
      if (inked === 0) throw new Error('the invoice starter is drawn blank');
      // Arrow keys move between the starters; the name follows the starter until one is typed.
      await dialog.getByRole('radio', { name: 'Blank' }).focus();
      await page.keyboard.press('ArrowRight');
      if (!(await starter.isChecked())) throw new Error('ArrowRight did not choose the invoice');
      await page
        .waitForFunction(
          () => (document.getElementById('template-name') as HTMLInputElement).value === 'Invoice',
          null,
          { timeout: 5000 },
        )
        .catch(() => {
          throw new Error('the name did not follow the starter');
        });
      // Every layout comes in every style; the chosen document follows the style.
      await dialog.getByLabel('Style').selectOption('Swiss');
      await dialog.locator('[data-testid="starter-page-invoice-swiss"][data-ready]').waitFor({
        timeout: 20_000,
      });
      if (!(await starter.isChecked())) throw new Error('the invoice is not chosen in Swiss');
      await dialog.getByLabel('Style').selectOption('Classic');
      await dialog.locator('[data-testid="starter-page-invoice"][data-ready]').waitFor();
      await axeOn(page, '[role="dialog"]', 'new template dialog');
      if (process.env.STUDIO_SHOTS) {
        await page.screenshot({ path: join(process.env.STUDIO_SHOTS, 'starters.png') });
      }
      // Template names here must not match other journeys' filters.
      await dialog.getByLabel('Name', { exact: true }).fill('Harbour billing');
      await dialog.getByRole('button', { name: 'Create and open' }).click();
      await page.waitForURL('**/edit');
      await page.waitForFunction(() => document.documentElement.dataset.editorReady === 'true');
      await page.locator('[data-page="0"]').waitFor();
      await page.getByRole('button', { name: 'Publish', exact: true }).click();
      const publish = page.getByRole('dialog', { name: 'Publish version 1' });
      await publish.getByText(/Nothing is published yet/).waitFor({ timeout: 20_000 });
      await publish.getByRole('button', { name: 'Publish version 1' }).click();
      await page.getByTestId('published-version').getByText('Version 1 published').waitFor();
      const seconds = (Date.now() - started) / 1000;
      console.log(`  invoice from a starter to version 1: ${seconds.toFixed(1)} s`);
      if (seconds > 300) throw new Error('an invoice took more than five minutes');
      const workspaceId = new URL(page.url()).pathname.match(/^\/w\/([^/]+)/)?.[1];
      await page.goto(`${origin}/w/${workspaceId}/templates`);
    },
  );

  await journey(
    'fills the published invoice in a form, sees its page, and downloads the PDF',
    page,
    async () => {
      await page.getByRole('link', { name: 'Harbour billing', exact: true }).first().click();
      await page.getByRole('link', { name: 'Fill in' }).click();
      await page.getByRole('heading', { name: 'Fill Harbour billing' }).waitFor();
      const version = page.getByLabel('Version', { exact: true });
      if ((await version.inputValue()) !== '1')
        throw new Error('the fill page did not pick version 1');
      const form = page.getByRole('form', { name: 'Data for Harbour billing' });
      // Pressing Create PDF on an empty form shows every problem at its field.
      await form.getByRole('button', { name: 'Create PDF' }).click();
      await form.getByText(/problems to fix/).waitFor();
      const number = form.getByLabel('Number', { exact: true });
      if ((await number.getAttribute('aria-invalid')) !== 'true') {
        throw new Error('the missing invoice number is not marked');
      }
      await form.getByRole('button', { name: 'Fill with sample data' }).click();
      await form.getByText(/problems to fix/).waitFor({ state: 'detached' });
      await page.locator('[data-testid="fill-preview"][data-ready]').waitFor({ timeout: 20_000 });
      // A wrong number is named at its cell, and the page waits until it is fixed.
      const qty = form.getByLabel('Qty, row 1', { exact: true });
      await qty.fill('lots');
      await form.getByText('1 problem to fix.').waitFor();
      if ((await qty.getAttribute('aria-invalid')) !== 'true')
        throw new Error('the bad qty is not marked');
      await qty.fill('3');
      await form.getByText(/problem to fix/).waitFor({ state: 'detached' });
      // Rows are added and removed.
      const rows = form.locator('[data-field="items"] tbody tr');
      const before = await rows.count();
      await form.getByRole('button', { name: 'Add a row' }).click();
      await form.getByText(/problems? to fix/).waitFor();
      await form.getByRole('button', { name: `Remove items ${before + 1}` }).click();
      if ((await rows.count()) !== before) throw new Error('the added row was not removed');
      await number.fill('INV-2027-001');
      await axeOn(page, 'main', 'form-fill page');
      if (process.env.STUDIO_SHOTS) {
        await page.screenshot({ path: join(process.env.STUDIO_SHOTS, 'fill.png') });
      }
      const [download] = await Promise.all([
        page.waitForEvent('download', { timeout: 30_000 }),
        form.getByRole('button', { name: 'Create PDF' }).click(),
      ]);
      const path = await download.path();
      const head = Buffer.from(await Bun.file(path).arrayBuffer())
        .subarray(0, 5)
        .toString('latin1');
      if (head !== '%PDF-') throw new Error(`the download is not a PDF (${head})`);
      await form.getByText('The PDF is downloaded.').waitFor();
      const workspaceId = new URL(page.url()).pathname.match(/^\/w\/([^/]+)/)?.[1];
      await page.goto(`${origin}/w/${workspaceId}/templates`);
    },
  );

  await journey(
    'shares the invoice as a public form link that a stranger fills, and turns it off',
    page,
    async () => {
      await page.getByRole('link', { name: 'Harbour billing', exact: true }).first().click();
      await page.getByRole('heading', { name: 'Form links' }).waitFor();
      // A link fills what production serves.
      await page.getByRole('button', { name: 'Deploy to production' }).click();
      await page.getByText('Deployed production version 1').waitFor();
      await page.getByRole('button', { name: 'New form link' }).click();
      const dialog = page.getByRole('dialog', { name: 'New form link' });
      await dialog.getByLabel('Name', { exact: true }).fill('Harbour web orders');
      await dialog.getByLabel('Mode').selectOption('live');
      await dialog.getByLabel('Most PDFs (optional)').fill('5');
      await dialog.getByRole('button', { name: 'Create link' }).click();
      const shown = dialog.getByLabel('New form link');
      await shown.waitFor();
      const url = await shown.inputValue();
      if (!/\/f\/pf_[\w-]{43}$/.test(url)) throw new Error(`unexpected form link ${url}`);
      await dialog.getByRole('button', { name: 'Done' }).click();
      await page.getByRole('cell', { name: /^Harbour web orders/ }).waitFor();

      // A stranger: no session, no cookies.
      const stranger = await browser.newContext({ viewport: { width: 1024, height: 900 } });
      try {
        const visitor = await stranger.newPage();
        await visitor.goto(url);
        await visitor.getByRole('heading', { name: 'Harbour billing' }).waitFor();
        const form = visitor.getByRole('form', { name: 'Harbour billing' });
        await form.getByRole('button', { name: 'Get the PDF' }).click();
        await form.getByText(/problems to fix/).waitFor();
        await form.getByLabel('Number', { exact: true }).fill('W-1001');
        await form.getByLabel('Date', { exact: true }).fill('2026-12-20');
        await form.getByLabel('Due date', { exact: true }).fill('2027-01-19');
        await form.getByLabel('Tax rate', { exact: true }).fill('0.2');
        const seller = form.getByRole('group', { name: 'Seller' });
        await seller.getByLabel('Name', { exact: true }).fill('Harbour Supplies');
        await seller.getByLabel('Address', { exact: true }).fill('1 Quay Street');
        await seller.getByLabel('Vat id', { exact: true }).fill('GB123456789');
        await seller.getByLabel('Iban', { exact: true }).fill('GB33BUKB20201555555555');
        const customer = form.getByRole('group', { name: 'Customer' });
        await customer.getByLabel('Name', { exact: true }).fill('Ada Lovelace');
        await customer.getByLabel('Address', { exact: true }).fill('12 St James Square');
        const rows = form.locator('[data-field="items"] tbody tr');
        if ((await rows.count()) === 0)
          await form.getByRole('button', { name: 'Add a row' }).click();
        await form.getByLabel('Description, row 1', { exact: true }).fill('Rope, 20 m');
        await form.getByLabel('Qty, row 1', { exact: true }).fill('2');
        await form.getByLabel('Price, row 1', { exact: true }).fill('15.5');
        await form.getByLabel('Amount, row 1', { exact: true }).fill('31');
        await form.getByText(/problems? to fix/).waitFor({ state: 'detached' });
        await axeOn(visitor, 'main', 'public form page');
        if (process.env.STUDIO_SHOTS) {
          await visitor.screenshot({ path: join(process.env.STUDIO_SHOTS, 'public-form.png') });
        }
        const [download] = await Promise.all([
          visitor.waitForEvent('download', { timeout: 30_000 }),
          form.getByRole('button', { name: 'Get the PDF' }).click(),
        ]);
        const head = Buffer.from(await Bun.file(await download.path()).arrayBuffer())
          .subarray(0, 5)
          .toString('latin1');
        if (head !== '%PDF-') throw new Error(`the form gave no PDF (${head})`);
        await form.getByText('Your PDF is downloaded.').waitFor();

        // The owner sees the use and turns the link off; the stranger's page stops working.
        await page.reload();
        const row = page.getByRole('row', { name: /Harbour web orders/ });
        await row.getByText('1 of 5').waitFor();
        await row.getByRole('button', { name: 'Turn off Harbour web orders' }).click();
        await row.getByText('Turned off').waitFor();
        await visitor.reload();
        await visitor.getByText(/does not work any more/).waitFor();
      } catch (error) {
        const visitor = stranger.pages()[0];
        await visitor
          ?.screenshot({ path: join(tmpdir(), 'studio-e2e-public-form.png') })
          .catch(() => {});
        throw error;
      } finally {
        await stranger.close();
      }
      const workspaceId = new URL(page.url()).pathname.match(/^\/w\/([^/]+)/)?.[1];
      await page.goto(`${origin}/w/${workspaceId}/templates`);
    },
  );

  await journey(
    'makes a component, uses it twice, edits it once, and detaches a copy',
    page,
    async () => {
      const workspaceId = new URL(page.url()).pathname.match(/^\/w\/([^/]+)/)?.[1] as string;
      const para = (id: string, text: string) => ({
        id,
        t: 'paragraph',
        runs: [{ r: 'text', text }],
      });
      const templateId = await page.evaluate(
        async ([w, body]) => {
          const response = await fetch(`/v1/workspaces/${w}/templates`, {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body,
          });
          return ((await response.json()) as { id: string }).id;
        },
        [
          workspaceId,
          JSON.stringify({
            name: 'Parts letter',
            template: {
              formatVersion: 2,
              fonts: [{ id: 'body', family: 'Noto Sans', source: 'builtin' }],
              sections: [
                {
                  id: 's1',
                  page: { size: 'A4', margins: { top: 56, right: 56, bottom: 56, left: 56 } },
                  body: [para('head', 'Acme letterhead'), para('text', 'Dear reader')],
                },
              ],
            },
          }),
        ] as const,
      );
      const draft = () =>
        page.evaluate(
          async ([w, t]) =>
            (
              (await (await fetch(`/v1/workspaces/${w}/templates/${t}`)).json()) as {
                draft: {
                  components?: Record<string, { runs?: { text: string }[] }[]>;
                  sections: { body: { id: string; t: string; ref?: string }[] }[];
                };
              }
            ).draft,
          [workspaceId, templateId] as const,
        );
      const saved = () =>
        page.getByText('Saved', { exact: true }).waitFor({ state: 'visible', timeout: 10_000 });
      await page.goto(`${origin}/w/${workspaceId}/templates/${templateId}/edit`);
      await page.waitForFunction(() => document.documentElement.dataset.editorReady === 'true');

      // Make a component of the letterhead.
      await page.getByRole('tab', { name: 'Outline' }).click();
      await page.getByRole('button', { name: 'Text: Acme letterhead' }).click();
      await page.getByRole('tab', { name: 'Components' }).click();
      await page.getByRole('button', { name: 'Make component' }).click();
      await page.getByLabel('Name of the new component').fill('Letterhead');
      await page.getByRole('button', { name: 'Make', exact: true }).click();
      await page.getByTestId('instance-properties').waitFor();
      // A second instance after the text.
      await page.getByRole('tab', { name: 'Outline' }).click();
      await page.getByRole('button', { name: 'Text: Dear reader' }).click();
      await page.getByRole('tab', { name: 'Components' }).click();
      await page.getByRole('button', { name: 'Add Letterhead' }).click();
      await page.locator('[data-component="Letterhead"]').getByText('Used 2 times').waitFor();
      await axeOn(page, '[aria-label="Left panel"]', 'components panel');
      await saved();
      let doc = await draft();
      const kinds = doc.sections[0]?.body.map((b) => (b.t === 'component' ? `@${b.ref}` : b.id));
      if (kinds?.join(',') !== '@Letterhead,text,@Letterhead')
        throw new Error(`unexpected body: ${kinds?.join(',')}`);

      // Edit it once: both places follow.
      await page.getByRole('button', { name: 'More for Letterhead' }).click();
      await page.getByRole('menuitem', { name: 'Edit' }).click();
      await page.getByTestId('component-bar').waitFor();
      await page.waitForTimeout(300);
      const guide = await page
        .locator('[data-page="0"] [data-testid="margin-guide"]')
        .boundingBox();
      if (!guide) throw new Error('no margin guide');
      await page.mouse.click(guide.x + 8, guide.y + 8);
      await page.getByTestId('caret').waitFor();
      await page.getByTestId('text-input').press('End');
      await page.keyboard.type(' Ltd');
      await page.waitForTimeout(300);
      if (process.env.STUDIO_SHOTS) {
        await page.screenshot({ path: join(process.env.STUDIO_SHOTS, 'component-edit.png') });
      }
      await page.getByRole('button', { name: 'Done', exact: true }).click();
      await page.getByTestId('component-bar').waitFor({ state: 'detached' });
      await saved();
      doc = await draft();
      const text = doc.components?.Letterhead?.[0]?.runs?.map((r) => r.text).join('');
      if (text !== 'Acme letterhead Ltd') throw new Error(`component text is ${text}`);
      if (doc.sections[0]?.body.length !== 3) throw new Error('editing changed the document');

      // Properties: edit from an instance, then detach the second one.
      await page.getByRole('tab', { name: 'Outline' }).click();
      await page.getByRole('button', { name: 'Component: Letterhead' }).last().click();
      await page.getByRole('button', { name: 'Edit component' }).click();
      await page.getByTestId('component-bar').waitFor();
      await page.getByRole('button', { name: 'Done', exact: true }).click();
      await page.getByRole('button', { name: 'Component: Letterhead' }).last().click();
      await page.getByRole('button', { name: 'Detach' }).click();
      await page.getByRole('tab', { name: 'Components' }).click();
      await page.locator('[data-component="Letterhead"]').getByText('Used once').waitFor();
      await saved();
      doc = await draft();
      const last = doc.sections[0]?.body.at(-1) as { t: string; runs?: { text: string }[] };
      if (last.t !== 'paragraph' || last.runs?.[0]?.text !== 'Acme letterhead Ltd')
        throw new Error('the detached copy is not the component’s text');
      // Undo brings the instance back.
      await page.getByRole('button', { name: 'Undo' }).click();
      await page.locator('[data-component="Letterhead"]').getByText('Used 2 times').waitFor();
      await page.goto(`${origin}/w/${workspaceId}/templates`);
    },
  );

  await journey('reads usage and the audit log, and checks the chain', page, async () => {
    await page.getByRole('link', { name: 'Usage' }).click();
    await expectVisible(page, 'Credits left');
    await page.getByRole('link', { name: 'Audit log' }).click();
    // Editor saves fill the first page: look for each action by the filter.
    const filter = page.getByPlaceholder('Action, such as template.published');
    for (const action of ['template.published', 'template.updated', 'api_key.revoked']) {
      await filter.fill(action);
      await page.locator('tbody td', { hasText: action }).first().waitFor({ timeout: 10_000 });
    }
    await filter.fill('');
    await page.getByRole('button', { name: 'Check the chain' }).click();
    await expectVisible(page, /events are intact/);
  });

  await journey(
    'generates orders from a spreadsheet: columns, grouped rows, a job and its zip',
    page,
    async () => {
      await page.goto(origin);
      await page.waitForURL('**/w/*/templates');
      const workspaceId = new URL(page.url()).pathname.match(/^\/w\/([^/]+)/)?.[1] as string;
      // A published template with a list, made through the API.
      const template = {
        ...build.template(
          [build.section([build.heading(1, [build.text('Order '), build.field('number')])])],
          { fonts: [{ id: 'body', family: 'Noto Sans', source: 'builtin' as const }] },
        ),
        dataSchema: {
          type: 'object',
          required: ['number'],
          properties: {
            number: { type: 'string' },
            lines: {
              type: 'array',
              items: {
                type: 'object',
                properties: { item: { type: 'string' }, qty: { type: 'integer' } },
              },
            },
          },
        },
      };
      const templateId = await page.evaluate(
        async ([w, body]) => {
          const made = await fetch(`/v1/workspaces/${w}/templates`, {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ name: 'Spreadsheet orders', template: body }),
          });
          const { id } = (await made.json()) as { id: string };
          await fetch(`/v1/workspaces/${w}/templates/${id}/publish`, { method: 'POST' });
          return id;
        },
        [workspaceId, template as unknown] as [string, unknown],
      );
      await page.goto(`${origin}/w/${workspaceId}/templates/${templateId}`);
      await page.getByRole('link', { name: 'From a spreadsheet' }).click();
      await page
        .getByRole('heading', { name: 'Generate Spreadsheet orders from a spreadsheet' })
        .waitFor();
      await page.getByLabel('File').setInputFiles({
        name: 'orders.csv',
        mimeType: 'text/csv',
        buffer: Buffer.from('Number,Item,Qty,Note\nA-1,Desk,2,x\nA-1,Chair,4,y\nA-2,Lamp,1,z\n'),
      });
      await expectVisible(page, '3 rows give 3 documents.');
      await page.getByLabel('Field for Item').selectOption('lines[].item');
      await page.getByLabel('Field for Qty').selectOption('lines[].qty');
      await page.getByLabel('One document per').selectOption({ label: 'Value of “Number”' });
      await expectVisible(page, '3 rows give 2 documents.');
      await expectVisible(page, 'No problems');
      await page.getByLabel('Name each PDF by').selectOption('number');
      await page.getByRole('button', { name: 'Generate 2 documents' }).click();
      await page.getByRole('link', { name: 'Download orders.zip' }).waitFor({ timeout: 30_000 });
      await expectVisible(page, /Done: 2 documents/);
    },
  );

  await journey(
    'schedules the orders: a refused run says why, then runs and offers its file',
    page,
    async () => {
      await page.getByRole('link', { name: 'Schedules' }).click();
      await page.getByRole('heading', { name: 'Schedules', level: 1 }).waitFor();
      await page.getByRole('button', { name: 'New schedule' }).click();
      const dialog = page.getByRole('dialog', { name: 'New schedule' });
      await dialog.getByLabel('Name').fill('Weekly orders');
      await dialog.getByLabel('Template').selectOption({ label: 'Spreadsheet orders' });
      await dialog.getByLabel('When').selectOption({ label: 'Every Monday at 08:00' });
      await dialog.getByLabel('Time zone').fill('Europe/Berlin');
      await dialog.getByLabel('Data', { exact: true }).selectOption('records');
      await dialog.getByLabel('Records').fill('[{"number":"W-1"},{"number":"W-2"}]');
      await dialog.getByRole('button', { name: 'Create schedule' }).click();
      await dialog.waitFor({ state: 'detached' });
      await expectVisible(page, 'Weekly orders');
      await expectVisible(page, '2 kept records');
      // Not deployed to production yet: the run is refused and says why.
      await page.getByRole('button', { name: 'Run now' }).click();
      await expectVisible(page, 'Did not run');
      const workspaceId = new URL(page.url()).pathname.match(/^\/w\/([^/]+)/)?.[1] as string;
      await page.evaluate(async (w) => {
        const list = (await (
          await fetch(`/v1/workspaces/${w}/templates?q=Spreadsheet%20orders`)
        ).json()) as { id: string }[];
        await fetch(`/v1/workspaces/${w}/templates/${list[0]?.id}/environments/production`, {
          method: 'PUT',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ version: 1 }),
        });
      }, workspaceId);
      await page.getByRole('button', { name: 'Run now' }).click();
      await page.getByRole('link', { name: 'Download' }).waitFor({ timeout: 30_000 });
      await page.getByRole('switch', { name: 'Weekly orders on' }).click();
      await page.getByRole('switch', { name: 'Weekly orders on', checked: false }).waitFor();
      await page.getByRole('button', { name: 'Delete Weekly orders' }).click();
      await expectVisible(page, 'No schedules yet.');
    },
  );

  await journey(
    'delivers the orders: an email list gets a link to the file, and can unsubscribe',
    page,
    async () => {
      const address = `accounts-${Date.now()}@example.com`;
      await page.getByRole('link', { name: 'Delivery' }).click();
      await page.getByRole('heading', { name: 'Delivery', level: 1 }).waitFor();
      await expectVisible(page, 'No delivery targets yet.');
      await page.getByRole('button', { name: 'New target' }).click();
      const dialog = page.getByRole('dialog', { name: 'New delivery target' });
      await dialog.getByLabel('Name').fill('Accounts team');
      await dialog.getByLabel('Addresses').fill(address);
      await dialog.getByLabel('Message').fill('This week’s orders.');
      await dialog.getByRole('button', { name: 'Create target' }).click();
      await dialog.waitFor({ state: 'detached' });
      await expectVisible(page, address);
      await page.getByRole('button', { name: 'Send a test' }).click();
      await expectVisible(page, 'Test sent');
      // A schedule that sends each run's file to the list.
      await page.getByRole('link', { name: 'Schedules' }).click();
      await page.getByRole('button', { name: 'New schedule' }).click();
      const form = page.getByRole('dialog', { name: 'New schedule' });
      await form.getByLabel('Name').fill('Orders to accounts');
      await form.getByLabel('Template').selectOption({ label: 'Spreadsheet orders' });
      await form.getByLabel('Data', { exact: true }).selectOption('records');
      await form.getByLabel('Records').fill('[{"number":"D-1"}]');
      await form.getByLabel('Accounts team (email)').check();
      await form.getByRole('button', { name: 'Create schedule' }).click();
      await form.waitFor({ state: 'detached' });
      await expectVisible(page, /sent to 1 target/);
      await page.getByRole('button', { name: 'Run now' }).click();
      await page.getByRole('link', { name: 'Download' }).waitFor({ timeout: 30_000 });
      // The mock mail provider shows what it sent (mail is mocked until launch).
      let text = '';
      for (let i = 0; i < 60 && !text.includes('Download '); i += 1) {
        const sent = (await (
          await page.request.get(`${origin}/v1/dev/mail?to=${encodeURIComponent(address)}`)
        ).json()) as { text: string }[];
        text = sent[0]?.text ?? '';
        if (!text.includes('Download ')) await page.waitForTimeout(500);
      }
      if (!text.includes('This week’s orders.')) throw new Error(`delivery mail: ${text}`);
      const link = /Download \S+ \([^)]+\): (\S+)/.exec(text)?.[1] as string;
      const file = await page.request.get(link);
      if (file.status() !== 200 || (await file.body()).byteLength < 100) {
        throw new Error(`download link answered ${file.status()}`);
      }
      const stop = /To stop these emails: (\S+)/.exec(text)?.[1] as string;
      await page.goto(stop);
      await page.getByRole('button', { name: `Stop emails to ${address}` }).click();
      await expectVisible(page, /will get no more documents/);
      await page.goto(origin);
      await page.waitForURL('**/w/*/templates');
      await page.getByRole('link', { name: 'Schedules' }).click();
      await page.getByRole('button', { name: 'Delete Orders to accounts' }).click();
      await expectVisible(page, 'No schedules yet.');
    },
  );

  await journey('buys a plan and credits with the mock payment page', page, async () => {
    await page.getByRole('link', { name: 'Billing' }).click();
    await page.getByRole('heading', { name: 'Billing', level: 1 }).waitFor();
    await page.getByLabel('Country').selectOption('IN');
    await page.getByLabel('Name on invoices').fill('Harbour Ltd');
    await page.getByRole('button', { name: 'Save billing details' }).click();
    await expectVisible(page, 'Prices in INR, paid through razorpay.');
    // Rupees from the country's price list.
    await expectVisible(page, /1,499\.00/);
    // Starter: the support journey later moves this workspace to Pro.
    await page.getByRole('button', { name: 'Choose Starter' }).click();
    await page.waitForURL('**/billing/mock-checkout/**');
    await expectVisible(page, 'Starter plan, monthly');
    await page.getByRole('button', { name: /^Pay / }).click();
    await page.waitForURL('**/billing?checkout=*');
    await expectVisible(page, 'Paid: Starter plan, monthly. Thank you.');
    await expectVisible(page, /Paid until/);
    await page.getByRole('button', { name: 'Starter, current plan' }).waitFor();
    // A declined card changes nothing and says so.
    await page.getByRole('button', { name: 'Buy 1,000 credits' }).click();
    await page.waitForURL('**/billing/mock-checkout/**');
    await page.getByRole('button', { name: 'Decline the card' }).click();
    await page.waitForURL('**/billing?checkout=*');
    await expectVisible(page, /did not go through \(failed\)/);
    await page.locator('tbody td', { hasText: 'succeeded' }).first().waitFor();
    await page.getByRole('link', { name: 'Usage' }).click();
    await page.getByText('starter', { exact: true }).waitFor();
  });

  await journey(
    'finds the invoice through the API playground and copies the call',
    page,
    async () => {
      await page.goto(origin);
      await page.waitForURL('**/w/*/templates');
      await page.getByRole('link', { name: 'API playground' }).click();
      await page.getByRole('heading', { name: 'API playground' }).waitFor();
      const find = page.getByLabel('Find an operation');
      const operations = page.getByRole('navigation', { name: 'Operations' });
      await operations.getByRole('button').first().waitFor();
      // Staff routes are not offered.
      await find.fill('/v1/admin');
      await operations.getByRole('button').first().waitFor({ state: 'detached', timeout: 10_000 });
      await find.fill('templates');
      await operations.getByRole('button', { name: 'GET …/templates', exact: true }).click();
      await page
        .getByRole('heading', { name: 'GET /v1/workspaces/{workspaceId}/templates' })
        .waitFor();
      await page.getByLabel('q (query, optional)').fill('Harbour');
      await page.getByRole('button', { name: 'Send', exact: true }).click();
      const answer = page.getByTestId('playground-answer');
      await answer.getByText('200', { exact: true }).waitFor();
      await answer.getByText(/"name": "Harbour billing"/).waitFor();
      // A body that is not JSON is caught before it is sent.
      await operations.getByRole('button', { name: 'POST …/templates', exact: true }).click();
      const body = page.getByLabel('Body (JSON)');
      if (!(await body.inputValue()).includes('"name": ""')) throw new Error('no starting body');
      await body.fill('{ not json');
      await page.getByRole('button', { name: 'Send', exact: true }).click();
      await page.getByText('The body is not valid JSON.').waitFor();
      await page.getByRole('button', { name: 'Copy as curl' }).click();
      const curl = await page.evaluate(() => navigator.clipboard.readText());
      if (!curl.includes('$PAGELOOM_API_KEY') || !curl.startsWith('curl -X POST')) {
        throw new Error(`unexpected curl: ${curl}`);
      }
      await axeOn(page, 'main', 'API playground');
      if (process.env.STUDIO_SHOTS) {
        await page.screenshot({ path: join(process.env.STUDIO_SHOTS, 'playground.png') });
      }
    },
  );

  await journey(
    'support finds the workspace, adds credits and changes its plan',
    page,
    async () => {
      const staff = await browser.newContext({ viewport: { width: 1280, height: 900 } });
      try {
        const desk = await staff.newPage();
        const staffEmail = `support-${Date.now()}@example.com`;
        await desk.goto(`${origin}/sign-up`);
        await desk.getByLabel('Name', { exact: true }).fill('Sam Support');
        await desk.getByLabel('Email', { exact: true }).fill(staffEmail);
        await desk.getByLabel('Password', { exact: true }).fill('correct horse battery staple');
        await desk.getByRole('button', { name: 'Create account' }).click();
        await desk.waitForURL('**/w/*/templates');
        // Not staff yet: the panel is not there.
        await desk.goto(`${origin}/admin`);
        await desk.getByText('Page not found.').waitFor();
        const sql = new SQL(process.env.DATABASE_URL as string, { max: 1 });
        await sql`update "user" set role = 'admin' where email = ${staffEmail}`;
        await sql.close();
        await desk.goto(origin);
        await desk.waitForURL('**/w/*/templates');
        await desk.getByRole('button', { name: 'Account: Sam Support' }).click();
        await desk.getByRole('menuitem', { name: 'Admin' }).click();
        await desk.getByRole('heading', { name: 'Pageloom admin' }).waitFor();
        await desk.getByLabel('Workspace, email or ID').fill(email);
        await desk.getByRole('button', { name: 'Find' }).click();
        await desk.getByRole('cell', { name: email, exact: true }).first().waitFor();
        await desk.getByRole('button', { name: "Ann Example's workspace" }).click();
        await desk.getByRole('heading', { name: "Ann Example's workspace" }).waitFor();
        const before = Number(
          (await desk.getByText(/balance \d+/).textContent())?.match(/balance (\d+)/)?.[1],
        );
        await desk.getByLabel('Add credits').fill('50');
        await desk.getByLabel('Reason', { exact: true }).fill('Support goodwill');
        await desk.getByRole('button', { name: 'Add', exact: true }).click();
        await desk.getByText(`balance ${before + 50}`).waitFor();
        await desk.getByLabel('Plan', { exact: true }).selectOption('pro');
        await desk.getByRole('button', { name: 'Change plan' }).click();
        await desk.locator('button:disabled', { hasText: 'Change plan' }).waitFor();
        await desk.getByRole('tab', { name: 'Members' }).click();
        await desk.getByRole('cell', { name: email, exact: true }).first().waitFor();
        await desk.getByRole('tab', { name: 'Audit log' }).click();
        await desk.getByText('admin.workspace_viewed').waitFor();
        // The billing journey's purchase changed the plan too.
        await desk.getByText('workspace.plan_changed').first().waitFor();
        await axeOn(desk, 'main', 'admin panel');
        if (process.env.STUDIO_SHOTS) {
          await desk.screenshot({ path: join(process.env.STUDIO_SHOTS, 'admin.png') });
        }
      } catch (error) {
        await staff
          .pages()[0]
          ?.screenshot({ path: join(tmpdir(), 'studio-e2e-admin.png') })
          .catch(() => {});
        throw error;
      } finally {
        await staff.close();
      }
      // Ann sees in her own audit log that staff looked.
      await page.goto(origin);
      await page.getByRole('link', { name: 'Audit log' }).click();
      await page.getByLabel('Filter by action').fill('admin.workspace_viewed');
      await page.getByRole('cell', { name: 'admin.workspace_viewed' }).first().waitFor();
    },
  );

  // Teammates (adr/0237): invited by mail, address confirmed, role changed, removed.
  await journey('invites a teammate, who confirms their address and joins', page, async () => {
    const mate = `mate-${Date.now()}@example.com`;
    const linkIn = async (subject: string) => {
      const mails = (await (
        await fetch(`${origin}/v1/dev/mail?to=${encodeURIComponent(mate)}`)
      ).json()) as { subject: string; text: string }[];
      const link = mails
        .find((m) => m.subject.includes(subject))
        ?.text.match(/https?:\/\/\S+/)?.[0];
      if (!link) throw new Error(`no link in the mail "${subject}"`);
      return link;
    };
    const other = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    try {
      await page.goto(origin);
      await page.waitForURL('**/w/*/templates');
      const workspaceId = new URL(page.url()).pathname.split('/')[2];
      await page.getByRole('link', { name: 'Members' }).click();
      await page.getByLabel('Email', { exact: true }).fill(mate);
      await page.getByLabel('Role', { exact: true }).selectOption('viewer');
      await page.getByRole('button', { name: 'Invite', exact: true }).click();
      await page.getByText(`Invitation sent to ${mate}.`).waitFor();
      await page.getByTestId('invitations').getByText(mate).waitFor();
      await axeOn(page, 'main', 'members');
      if (process.env.STUDIO_SHOTS) {
        await page.screenshot({ path: join(process.env.STUDIO_SHOTS, 'members.png') });
      }

      // The mail's link survives signing up, and nobody joins before the address is confirmed.
      const desk = await other.newPage();
      await desk.goto(await linkIn('Join '));
      await desk.waitForURL('**/sign-in?*');
      await desk.getByRole('link', { name: 'Create an account' }).click();
      await desk.getByLabel('Name', { exact: true }).fill('Mo Mate');
      await desk.getByLabel('Email', { exact: true }).fill(mate);
      await desk.getByLabel('Password', { exact: true }).fill('correct horse battery staple');
      await desk.getByRole('button', { name: 'Create account' }).click();
      await desk.waitForURL('**/join/*');
      await desk.getByRole('button', { name: 'Send the link' }).click();
      await desk.getByText('Sent. Check your mailbox.').waitFor();
      await desk.goto(await linkIn('Confirm your email'));
      await desk.waitForURL('**/join/*');
      await desk.getByText('Your role: Viewer.').waitFor();
      await axeOn(desk, 'main', 'join');
      await desk.getByRole('button', { name: 'Join the workspace' }).click();
      await desk.waitForURL(`**/w/${workspaceId}/templates`);
      // A viewer sees the members and changes nobody.
      await desk.getByRole('link', { name: 'Members' }).click();
      await desk.getByRole('cell', { name: mate, exact: true }).waitFor();
      if (await desk.getByRole('button', { name: 'Invite', exact: true }).count())
        throw new Error('a viewer can invite');

      await page.reload();
      const role = page.getByLabel('Role of Mo Mate');
      await role.selectOption('editor');
      await page.waitForFunction(
        async ([w, address]) => {
          const list = await (await fetch(`/v1/workspaces/${w}/members`)).json();
          return list.find((m: { email: string }) => m.email === address)?.role === 'editor';
        },
        [workspaceId, mate] as const,
      );
      await page.getByRole('button', { name: 'Remove Mo Mate', exact: true }).click();
      await page.getByRole('button', { name: 'Yes, remove Mo Mate' }).click();
      await role.waitFor({ state: 'detached' });
    } finally {
      await other.close();
    }
  });

  // Feedback (adr/0235): sent from a workspace screen and the editor, read by staff.
  await journey('sends feedback, which staff read and mark done', page, async () => {
    const staff = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    const stamp = `The ruler jumps ${Date.now()}`;
    try {
      const desk = await staff.newPage();
      const staffEmail = `reader-${Date.now()}@example.com`;
      await desk.goto(`${origin}/sign-up`);
      await desk.getByLabel('Name', { exact: true }).fill('Rae Reader');
      await desk.getByLabel('Email', { exact: true }).fill(staffEmail);
      await desk.getByLabel('Password', { exact: true }).fill('correct horse battery staple');
      await desk.getByRole('button', { name: 'Create account' }).click();
      await desk.waitForURL('**/w/*/templates');
      const sql = new SQL(process.env.DATABASE_URL as string, { max: 1 });
      await sql`update "user" set role = 'admin' where email = ${staffEmail}`;
      await sql.close();
      // From the editor: typing goes to the message, not the page behind it.
      const made = await desk.evaluate(async () => {
        const [workspace] = await (await fetch('/v1/workspaces')).json();
        const response = await fetch(`/v1/workspaces/${workspace.id}/templates`, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ name: 'For feedback', starter: 'invoice' }),
        });
        return { workspaceId: workspace.id, templateId: (await response.json()).id };
      });
      await desk.goto(`${origin}/w/${made.workspaceId}/templates/${made.templateId}/edit`);
      await desk.waitForFunction(() => document.documentElement.dataset.editorReady === 'true');
      await desk.getByRole('button', { name: 'Send feedback' }).click();
      const dialog = desk.getByRole('dialog', { name: 'Send feedback' });
      await dialog.getByLabel('What is it?').selectOption('idea');
      await dialog.getByLabel('Your message').click();
      await desk.keyboard.type(`${stamp} editor`);
      await axeOn(desk, '[role="dialog"]', 'feedback dialog');
      if (process.env.STUDIO_SHOTS) {
        await desk.screenshot({ path: join(process.env.STUDIO_SHOTS, 'feedback.png') });
      }
      await dialog.getByRole('button', { name: 'Send', exact: true }).click();
      await dialog.getByText('Thank you.').waitFor();

      await page.goto(origin);
      await page.waitForURL('**/w/*/templates');
      await page.getByRole('button', { name: 'Send feedback' }).click();
      const mine = page.getByRole('dialog', { name: 'Send feedback' });
      await mine.getByLabel('Your message').fill(`${stamp} list`);
      await mine.getByRole('button', { name: 'Send', exact: true }).click();
      await mine.getByText('Thank you.').waitFor();
      await mine.getByText('Close', { exact: true }).first().click();

      await desk.goto(`${origin}/admin`);
      const inbox = desk.getByTestId('feedback-inbox');
      const fromEditor = inbox.getByRole('listitem').filter({ hasText: `${stamp} editor` });
      await fromEditor.getByText('/w/$workspaceId/templates/$templateId/edit').waitFor();
      const fromList = inbox.getByRole('listitem').filter({ hasText: `${stamp} list` });
      await fromList.getByText(email).waitFor();
      await axeOn(desk, '[data-testid="feedback-inbox"]', 'feedback inbox');
      if (process.env.STUDIO_SHOTS) {
        await desk.screenshot({
          path: join(process.env.STUDIO_SHOTS, 'inbox.png'),
          fullPage: true,
        });
      }
      await fromList.getByRole('button', { name: 'Mark done' }).click();
      await fromList.waitFor({ state: 'detached' });
      await inbox.getByLabel('Show feedback that is').selectOption('done');
      await fromList.waitFor();
    } finally {
      await staff.close();
    }
  });

  // Beta invites (adr/0234): staff invite an address, its mail's link makes that address's account.
  await journey('staff invite a beta user, who joins with the mailed link', page, async () => {
    const guest = `beta-${Date.now()}@example.com`;
    const staff = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    const visitor = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    try {
      const desk = await staff.newPage();
      const staffEmail = `inviter-${Date.now()}@example.com`;
      await desk.goto(`${origin}/sign-up`);
      await desk.getByLabel('Name', { exact: true }).fill('Ines Inviter');
      await desk.getByLabel('Email', { exact: true }).fill(staffEmail);
      await desk.getByLabel('Password', { exact: true }).fill('correct horse battery staple');
      await desk.getByRole('button', { name: 'Create account' }).click();
      await desk.waitForURL('**/w/*/templates');
      const sql = new SQL(process.env.DATABASE_URL as string, { max: 1 });
      await sql`update "user" set role = 'admin' where email = ${staffEmail}`;
      await sql.close();
      await desk.goto(`${origin}/admin`);
      const invites = desk.getByTestId('beta-invites');
      await invites.getByLabel('Emails, separated by commas or lines').fill(`Bea <${guest}>`);
      await invites.getByLabel('Note for staff (optional)').fill('Met at a meetup');
      await invites.getByRole('button', { name: 'Send invites' }).click();
      await invites.getByText(`Sent to ${guest}.`).waitFor();
      const row = invites.getByRole('row', { name: guest });
      await row.getByText('Waiting').waitFor();
      await axeOn(desk, '[data-testid="beta-invites"]', 'beta invites');
      if (process.env.STUDIO_SHOTS) {
        await desk.screenshot({ path: join(process.env.STUDIO_SHOTS, 'invites.png') });
      }

      const mails = (await (
        await fetch(`${origin}/v1/dev/mail?to=${encodeURIComponent(guest)}`)
      ).json()) as { text: string }[];
      const link = mails[0]?.text.match(/https?:\/\/\S+/)?.[0];
      if (!link) throw new Error('the invite mail has no link');
      const door = await visitor.newPage();
      // Without a link, an invite-only studio says so and shows no form.
      await door.route('**/v1/public/sign-up', (route) =>
        route.fulfill({ json: { mode: 'invite' } }),
      );
      await door.goto(`${origin}/sign-up`);
      await door.getByText('Pageloom is in private beta').waitFor();
      if (await door.getByLabel('Password').count()) throw new Error('the form shows uninvited');
      await axeOn(door, 'main', 'private beta notice');
      await door.goto(link);
      const address = door.getByLabel('Email', { exact: true });
      await address.waitFor();
      if ((await address.inputValue()) !== guest) throw new Error('the address is not filled in');
      if (await address.isEditable()) throw new Error('the invited address can be changed');
      await door.getByLabel('Name', { exact: true }).fill('Bea Beta');
      await door.getByLabel('Password', { exact: true }).fill('correct horse battery staple');
      await door.getByRole('button', { name: 'Create account' }).click();
      await door.waitForURL('**/w/*/templates');
      await door.goto(link);
      await door.getByText('This invite link does not work.').waitFor();

      await desk.reload();
      await row.getByText('Joined').waitFor();
    } finally {
      await staff.close();
      await visitor.close();
    }
  });

  // Phase 4 gate: every screen, in every theme, passes axe (the journeys above check single panels).
  await journey(
    'every screen passes axe in the light, dark and high-contrast themes',
    page,
    async () => {
      await page.goto(origin);
      await page.waitForURL('**/w/*/templates');
      const workspaceId = new URL(page.url()).pathname.match(/^\/w\/([^/]+)/)?.[1] as string;
      // Harbour billing when the earlier journeys ran; a template of that name when run alone.
      const templateId = await page.evaluate(async (w) => {
        const found = await fetch(`/v1/workspaces/${w}/templates?q=Harbour`);
        const list = (await found.json()) as { id: string }[];
        if (list[0]) return list[0].id;
        const made = await fetch(`/v1/workspaces/${w}/templates`, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ name: 'Harbour billing' }),
        });
        return ((await made.json()) as { id: string }).id;
      }, workspaceId);
      const w = `${origin}/w/${workspaceId}`;
      // Each screen is ready when its heading shows (the editor when its first layout is drawn).
      const heading = (name: string | RegExp) => () =>
        page.getByRole('heading', { name, level: 1 }).first().waitFor();
      const screens: [string, string, () => Promise<unknown>][] = [
        ['templates', `${w}/templates`, heading('Templates')],
        ['template page', `${w}/templates/${templateId}`, heading('Harbour billing')],
        ['form fill', `${w}/templates/${templateId}/fill`, heading('Fill Harbour billing')],
        ['import', `${w}/templates/import`, heading(/Import/)],
        ['API keys', `${w}/keys`, heading('API keys')],
        ['usage', `${w}/usage`, heading('Usage')],
        ['billing', `${w}/billing`, heading('Billing')],
        ['schedules', `${w}/schedules`, heading('Schedules')],
        ['delivery', `${w}/delivery`, heading('Delivery')],
        ['audit log', `${w}/audit`, heading('Audit log')],
        ['API playground', `${w}/playground`, heading('API playground')],
        [
          'editor',
          `${w}/templates/${templateId}/edit`,
          () => page.waitForFunction(() => document.documentElement.dataset.editorReady === 'true'),
        ],
      ];
      const failures: string[] = [];
      for (const theme of ['light', 'dark', 'contrast']) {
        await page.evaluate((t) => localStorage.setItem('pageloom.theme', t), theme);
        for (const [name, url, ready] of screens) {
          await page.goto(url);
          await ready();
          if ((await page.evaluate(() => document.documentElement.dataset.theme)) !== theme)
            throw new Error(`${name}: theme ${theme} not applied`);
          await axeOn(page, 'body', `${name}, ${theme}`).catch((error: Error) =>
            failures.push(error.message),
          );
        }
      }
      await page.evaluate(() => localStorage.removeItem('pageloom.theme'));
      // Signed out: the sign-in and sign-up screens.
      const stranger = await browser.newContext({ viewport: { width: 1280, height: 900 } });
      try {
        const visitor = await stranger.newPage();
        await visitor.goto(`${origin}/sign-in`);
        for (const theme of ['light', 'dark', 'contrast']) {
          await visitor.evaluate((t) => localStorage.setItem('pageloom.theme', t), theme);
          for (const path of ['sign-in', 'sign-up']) {
            await visitor.goto(`${origin}/${path}`);
            await visitor.getByLabel('Password', { exact: true }).waitFor();
            await axeOn(visitor, 'body', `${path}, ${theme}`).catch((error: Error) =>
              failures.push(error.message),
            );
          }
        }
      } finally {
        await stranger.close();
      }
      // Back to the templates, where the next journey starts.
      await page.goto(origin);
      await page.waitForURL('**/w/*/templates');
      if (failures.length > 0) throw new Error(failures.join(' | '));
    },
  );

  await journey(
    'asks the assistant for a heading, taps a suggestion, and undoes it in one step',
    page,
    async () => {
      await page.goto(origin);
      await page.waitForURL('**/w/*/templates');
      const workspaceId = new URL(page.url()).pathname.match(/^\/w\/([^/]+)/)?.[1] as string;
      const templateId = await page.evaluate(async (w) => {
        const made = await fetch(`/v1/workspaces/${w}/templates`, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ name: 'Assisted memo' }),
        });
        return ((await made.json()) as { id: string }).id;
      }, workspaceId);
      await page.goto(`${origin}/w/${workspaceId}/templates/${templateId}/edit`);
      await page.waitForFunction(() => document.documentElement.dataset.editorReady === 'true');
      await page.getByRole('tab', { name: 'Assistant' }).click();
      const message = page.getByRole('textbox', { name: 'Message to the assistant' });
      await message.fill('make it nicer');
      await message.press('Enter');
      // The mock model does not understand, so it asks with choices to tap.
      await page.getByRole('button', { name: 'Add a heading "Overview"' }).click();
      await expectVisible(page, 'Added the heading "Overview".');
      await page.getByRole('tab', { name: 'Outline' }).click();
      await page.getByRole('button', { name: 'Heading: Overview' }).waitFor();
      await axeOn(page, 'section[aria-label="Assistant"]', 'assistant panel');
      await page.getByRole('button', { name: 'Undo' }).click();
      await page.getByRole('button', { name: 'Heading: Overview' }).waitFor({ state: 'detached' });
      await page.getByRole('tab', { name: 'Assistant' }).click();
      await message.fill('remove block nowhere');
      await page.getByRole('button', { name: 'Send', exact: true }).click();
      await expectVisible(page, /I could not make that change/);
      await page.goto(origin);
      await page.waitForURL('**/w/*/templates');
    },
  );

  await journey(
    'comments on a template, resolves it, and accepts a suggested change',
    page,
    async () => {
      await page.goto(origin);
      await page.waitForURL('**/w/*/templates');
      const workspaceId = new URL(page.url()).pathname.match(/^\/w\/([^/]+)/)?.[1] as string;
      const templateId = await page.evaluate(async (w) => {
        const made = await fetch(`/v1/workspaces/${w}/templates`, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ name: 'Reviewed memo' }),
        });
        return ((await made.json()) as { id: string }).id;
      }, workspaceId);
      await page.goto(`${origin}/w/${workspaceId}/templates/${templateId}/edit`);
      await page.waitForFunction(() => document.documentElement.dataset.editorReady === 'true');
      await page.getByRole('tab', { name: 'Review' }).click();
      await page.getByRole('textbox', { name: 'New comment' }).fill('Who signs this memo?');
      await page.getByRole('button', { name: 'Comment', exact: true }).click();
      const threads = page.getByTestId('comment-threads');
      await threads.getByText('Who signs this memo?').waitFor();
      await threads.getByRole('button', { name: 'Resolve' }).click();
      await page.getByRole('button', { name: 'Show resolved (1)' }).waitFor();

      // Suggest a heading instead of saving it, then accept the suggestion.
      await page.getByLabel('Suggest changes instead of saving them').check();
      await page.getByRole('tab', { name: 'Assistant' }).click();
      const message = page.getByRole('textbox', { name: 'Message to the assistant' });
      await message.fill('add a heading "Approved"');
      await message.press('Enter');
      await expectVisible(page, 'Added the heading "Approved".');
      await page.getByRole('tab', { name: 'Review' }).click();
      await page.getByRole('textbox', { name: 'What your suggestion changes' }).fill('Add a title');
      await page.getByRole('button', { name: 'Send suggestion' }).click();
      const list = page.getByTestId('suggestions');
      await list.getByText('Add a title').waitFor();
      await list.getByRole('button', { name: 'Show changes' }).click();
      await page.getByTestId('suggestion-changes').getByText('Approved').waitFor();
      await axeOn(page, 'section[aria-label="Suggestions"]', 'review panel');
      await list.getByRole('button', { name: 'Accept' }).click();
      await page.getByRole('button', { name: 'Show decided (1)' }).waitFor();
      await page.getByRole('tab', { name: 'Outline' }).click();
      await page.getByRole('button', { name: 'Heading: Approved' }).waitFor();
      await page.goto(origin);
      await page.waitForURL('**/w/*/templates');
    },
  );

  await journey('requires an approval before publishing and asks for review', page, async () => {
    await page.goto(origin);
    await page.waitForURL('**/w/*/templates');
    const workspaceId = new URL(page.url()).pathname.match(/^\/w\/([^/]+)/)?.[1] as string;
    const templateId = await page.evaluate(async (w) => {
      const made = await fetch(`/v1/workspaces/${w}/templates`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ name: 'Regulated letter' }),
      });
      return ((await made.json()) as { id: string }).id;
    }, workspaceId);
    await page.goto(`${origin}/w/${workspaceId}/templates/${templateId}`);
    await expectVisible(page, 'Publishing needs no approval.');
    await page.getByRole('button', { name: 'Change approvals' }).click();
    await page.getByLabel('Approvals needed').selectOption('1');
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await expectVisible(page, 'Publishing needs 1 approval.');
    await page.getByRole('button', { name: 'Publish draft' }).click();
    const dialog = page.getByRole('dialog', { name: 'Publish version 1' });
    await dialog.getByTestId('set-summary').first().waitFor();
    await dialog.getByRole('button', { name: 'Publish version 1' }).click();
    await dialog.getByText(/needs approved review/).waitFor();
    await page.keyboard.press('Escape');
    await page.getByLabel('Note for the reviewers').fill('Legal wording checked');
    await page.getByRole('button', { name: 'Ask for review of the draft' }).click();
    const requests = page.getByTestId('publish-requests');
    await requests.getByText('Waiting for review').waitFor();
    await requests.getByText('Legal wording checked').waitFor();
    await axeOn(page, 'section[aria-labelledby="approvals"]', 'approvals');
    await requests.getByRole('button', { name: 'Withdraw request' }).click();
    await requests.getByText('Withdrawn').waitFor();
    await page.goto(origin);
    await page.waitForURL('**/w/*/templates');
  });

  await journey(
    'compares two published versions block by block and page by page',
    page,
    async () => {
      await page.goto(origin);
      await page.waitForURL('**/w/*/templates');
      const workspaceId = new URL(page.url()).pathname.match(/^\/w\/([^/]+)/)?.[1] as string;
      const templateId = await page.evaluate(async (w) => {
        const call = (path: string, method: string, body?: unknown) =>
          fetch(`/v1/workspaces/${w}${path}`, {
            method,
            headers: { 'content-type': 'application/json' },
            ...(body !== undefined && { body: JSON.stringify(body) }),
          }).then((r) => r.json());
        const paragraph = (text: string) => ({
          formatVersion: 2,
          fonts: [{ id: 'body', family: 'Noto Sans', source: 'builtin' }],
          sections: [
            {
              id: 's1',
              page: { size: 'A4', margins: { top: 56, right: 56, bottom: 56, left: 56 } },
              body: [{ id: 'terms', t: 'paragraph', runs: [{ r: 'text', text }] }],
            },
          ],
        });
        const made = await call('/templates', 'POST', {
          name: 'Versioned terms',
          template: paragraph('Pay within 30 days.'),
        });
        if (!made.id) throw new Error(JSON.stringify(made).slice(0, 300));
        await call(`/templates/${made.id}/publish`, 'POST');
        await call(`/templates/${made.id}/draft`, 'PUT', {
          template: paragraph('Pay within 14 days.'),
          revision: 1,
        });
        await call(`/templates/${made.id}/publish`, 'POST');
        return made.id as string;
      }, workspaceId);
      await page.goto(`${origin}/w/${workspaceId}/templates/${templateId}`);
      await page.getByRole('button', { name: 'Compare versions' }).click();
      const dialog = page.getByRole('dialog', { name: 'Compare versions' });
      const changes = dialog.getByTestId('version-changes');
      await changes.getByText('Pay within 30 days.').waitFor();
      await changes.getByText('Pay within 14 days.').waitFor();
      await dialog
        .getByTestId('pages-summary')
        .getByText('1 of 1 page print differently.')
        .waitFor();
      await dialog.getByLabel('Differences').check();
      await dialog
        .getByRole('img', { name: 'Page 1 with the differences marked in red' })
        .waitFor();
      await axeOn(page, '[role="dialog"]', 'version compare');
      await page.keyboard.press('Escape');
      await page.goto(origin);
      await page.waitForURL('**/w/*/templates');
    },
  );

  await journey(
    'turns the archive on and finds a generated PDF by its reference',
    page,
    async () => {
      await page.goto(origin);
      await page.waitForURL('**/w/*/templates');
      const workspaceId = new URL(page.url()).pathname.match(/^\/w\/([^/]+)/)?.[1] as string;
      await page.getByRole('link', { name: 'Archive' }).click();
      await page.getByLabel('Keep generated PDFs for').selectOption('30');
      await expectVisible(page, 'No archived documents.');
      const status = await page.evaluate(async (w) => {
        const call = (path: string, method: string, body?: unknown) =>
          fetch(`/v1/workspaces/${w}${path}`, {
            method,
            headers: { 'content-type': 'application/json' },
            ...(body !== undefined && { body: JSON.stringify(body) }),
          });
        const made = await (await call('/templates', 'POST', { name: 'Archived receipt' })).json();
        await call(`/templates/${made.id}/publish`, 'POST');
        const pdf = await call(`/templates/${made.id}/generate`, 'POST', {
          version: 1,
          pdf: { archiveReference: 'RCPT-1' },
        });
        return pdf.status;
      }, workspaceId);
      if (status !== 200) throw new Error(`generate: ${status}`);
      await page.reload();
      await page.getByLabel('Find by reference').fill('RCPT-1');
      const table = page.getByTestId('archive-table');
      await table.getByText('Archived receipt').waitFor();
      await table.getByRole('link', { name: /Download/ }).waitFor();
      await axeOn(page, 'main', 'archive');
      await table.getByRole('button', { name: /Delete/ }).click();
      await expectVisible(page, 'No archived documents.');
      await page.getByLabel('Keep generated PDFs for').selectOption('');
      await page.goto(origin);
      await page.waitForURL('**/w/*/templates');
    },
  );

  await journey('exports a template as a bundle and imports it back', page, async () => {
    await page.goto(origin);
    await page.waitForURL('**/w/*/templates');
    const workspaceId = new URL(page.url()).pathname.match(/^\/w\/([^/]+)/)?.[1] as string;
    const templateId = await page.evaluate(async (w) => {
      const response = await fetch(`/v1/workspaces/${w}/templates`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ name: 'Bundled letter' }),
      });
      return ((await response.json()) as { id: string }).id;
    }, workspaceId);
    await page.goto(`${origin}/w/${workspaceId}/templates/${templateId}`);
    const [download] = await Promise.all([
      page.waitForEvent('download'),
      page.getByRole('link', { name: 'Export' }).click(),
    ]);
    if (download.suggestedFilename() !== 'Bundled letter-draft.pageloom.zip')
      throw new Error(`bundle named ${download.suggestedFilename()}`);
    const file = join(tmpdir(), 'studio-e2e-bundle.pageloom.zip');
    await download.saveAs(file);
    await page.goto(`${origin}/w/${workspaceId}/templates/import`);
    await page.getByLabel('Pageloom bundle').check();
    await page.getByLabel('File').setInputFiles(file);
    await page.getByRole('button', { name: 'Import', exact: true }).click();
    await page.getByRole('heading', { name: '“studio-e2e-bundle” is ready to edit' }).waitFor();
    await page.goto(origin);
    await page.waitForURL('**/w/*/templates');
  });

  await journey('translates the invoice into German and previews a page', page, async () => {
    await page.getByRole('link', { name: 'Invoice', exact: true }).first().click();
    await page.getByRole('link', { name: 'Open editor' }).click();
    await page.waitForFunction(() => document.documentElement.dataset.editorReady === 'true');
    const [, workspaceId, templateId] =
      new URL(page.url()).pathname.match(/^\/w\/([^/]+)\/templates\/([^/]+)\/edit$/) ?? [];
    await page.getByRole('tab', { name: 'Languages' }).click();
    const panel = page.getByTestId('languages-panel');
    await panel.getByLabel('Language of the template’s text').fill('en');
    await panel.getByLabel('Data field that picks the language').fill('customer.language');
    await panel.getByLabel('Add a language').fill('de');
    await panel.getByRole('button', { name: 'Add', exact: true }).click();
    await panel.getByLabel('Translate into').waitFor();
    const first = panel.locator('textarea').first();
    await first.fill('Angebot');
    await first.press('Tab');
    await panel
      .getByTestId('translated-count')
      .getByText(/^1 of \d+ texts translated$/)
      .waitFor();
    await page.waitForFunction(() => {
      const canvas = document.querySelector<HTMLCanvasElement>('[data-testid="language-preview"]');
      return (canvas?.width ?? 0) > 1;
    });
    // The draft keeps the language settings and the translation once saved.
    let saved = '';
    for (let tries = 0; tries < 40; tries++) {
      const draft = await page.evaluate(
        async ([w, t]) =>
          (
            (await (await fetch(`/v1/workspaces/${w}/templates/${t}`)).json()) as {
              draft: {
                language?: string;
                languageFrom?: string;
                translations?: Record<string, Record<string, { text?: string }[]>>;
              };
            }
          ).draft,
        [workspaceId, templateId],
      );
      const texts = Object.values(draft.translations?.de ?? {});
      saved = JSON.stringify(draft.translations ?? null);
      if (
        draft.language === 'en' &&
        draft.languageFrom === 'customer.language' &&
        texts.length === 1 &&
        texts[0]?.[0]?.text === 'Angebot'
      )
        break;
      if (tries === 39) throw new Error(`draft languages not saved: ${saved}`);
      await page.waitForTimeout(250);
    }
    await page.goto(origin);
    await page.waitForURL('**/w/*/templates');
  });

  await journey('switches the studio to Arabic, right to left, and back', page, async () => {
    await page.getByRole('button', { name: 'Language: English' }).click();
    await page.getByRole('menuitemradio', { name: 'العربية' }).click();
    await page.waitForFunction(() => document.documentElement.dir === 'rtl');
    if ((await page.evaluate(() => document.documentElement.lang)) !== 'ar')
      throw new Error('html lang is not ar');
    await page.getByRole('link', { name: 'القوالب' }).first().waitFor();
    await axeOn(page, 'body', 'templates in Arabic');
    // The editor in Arabic: panels mirrored, texts translated, F6 still finds its regions.
    await page.getByRole('link', { name: 'Offer letter 2027', exact: true }).first().click();
    await page.getByRole('link', { name: 'افتح المحرر' }).click();
    await page.waitForFunction(() => document.documentElement.dataset.editorReady === 'true');
    await page.getByRole('toolbar', { name: 'التنسيق' }).waitFor();
    await axeOn(page, 'body', 'editor in Arabic');
    const inLeftPanel = () =>
      page.evaluate(() => document.activeElement?.closest('[data-region="Left panel"]') != null);
    for (let press = 0; press < 5 && !(await inLeftPanel()); press++)
      await page.keyboard.press('F6');
    if (!(await inLeftPanel())) throw new Error('F6 did not reach the left panel in Arabic');
    await page.goto(origin);
    await page.waitForURL('**/w/*/templates');
    await page.getByRole('button', { name: 'اللغة: العربية' }).click();
    await page.getByRole('menuitemradio', { name: 'English' }).click();
    await page.waitForFunction(() => document.documentElement.dir === 'ltr');
    await page.getByRole('link', { name: 'Templates' }).first().waitFor();
  });

  await journey('a partner page embeds the editor with an embed token', page, async () => {
    await page.goto(origin);
    await page.waitForURL('**/w/*/templates');
    const workspaceId = new URL(page.url()).pathname.match(/^\/w\/([^/]+)/)?.[1] as string;
    const partnerPort = freePort();
    const partnerOrigin = `http://127.0.0.1:${partnerPort}`;
    const session = await page.evaluate(
      async ([w, partner]) => {
        const made = await fetch(`/v1/workspaces/${w}/templates`, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ name: 'Partner invoice', starter: 'invoice' }),
        });
        const invoice = (await made.json()) as { id: string };
        const response = await fetch(`/v1/workspaces/${w}/embed-sessions`, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({
            templateId: invoice?.id,
            origin: partner,
            theme: { accent: '#0f766e' },
          }),
        });
        return (await response.json()) as { url: string; templateId: string };
      },
      [workspaceId, partnerOrigin] as const,
    );
    if (!session.url?.startsWith(`${origin}/embed/`)) throw new Error(`embed url ${session.url}`);
    // The partner's page: the loader script and a frame, with the events it hears.
    const partner = Bun.serve({
      port: partnerPort,
      hostname: '127.0.0.1',
      fetch: () =>
        new Response(
          `<!doctype html><html><body style="margin:0"><div id="editor" style="height:100vh"></div>
<script src="${origin}/embed.js"></script>
<script>window.events = [];
Pageloom.mount(document.getElementById('editor'), { url: ${JSON.stringify(session.url)},
  onReady: (e) => events.push(e.type), onSaved: (e) => events.push(e.type), onError: (e) => events.push(e.type) });
</script></body></html>`,
          { headers: { 'content-type': 'text/html' } },
        ),
    });
    try {
      await page.goto(partnerOrigin);
      await page.waitForFunction(() =>
        (window as unknown as { events: string[] }).events.includes('pageloom:ready'),
      );
      const frame = page.frameLocator('iframe');
      await frame.locator('html[data-editor-ready="true"]').waitFor({ timeout: 20_000 });
      // No way back to the studio, no publishing, no review: the partner's page owns those.
      if ((await frame.getByRole('button', { name: 'Publish' }).count()) > 0)
        throw new Error('publish shown in the embed');
      if ((await frame.getByRole('tab', { name: 'Review' }).count()) > 0)
        throw new Error('review shown in the embed');
      const accent = await frame
        .locator('html')
        .evaluate((html) => getComputedStyle(html).getPropertyValue('--pl-color-primary').trim());
      if (accent !== '#0f766e') throw new Error(`accent ${accent}`);
      // Typing saves the draft with the token, and the partner hears of it.
      const guide = await frame
        .locator('[data-page="0"] [data-testid="margin-guide"]')
        .boundingBox();
      if (!guide) throw new Error('no margin guide in the embed');
      await page.mouse.click(guide.x + 1, guide.y + 6);
      await frame.getByTestId('caret').waitFor();
      await page.keyboard.type('Embedded ');
      await page.waitForFunction(
        () => (window as unknown as { events: string[] }).events.includes('pageloom:saved'),
        undefined,
        { timeout: 10_000 },
      );
      // The same link outside the partner's page refuses to open.
      await page.goto(session.url);
      await page.getByText('This editor can only open inside the page it was made for.').waitFor();
    } finally {
      partner.stop(true);
    }
    await page.goto(origin);
    await page.waitForURL('**/w/*/templates');
  });

  await journey('single sign-on needs a Business plan and a known domain', page, async () => {
    await page.goto(origin);
    await page.waitForURL('**/w/*/templates');
    await page.getByRole('link', { name: 'Single sign-on' }).click();
    await page.getByRole('heading', { name: 'Single sign-on' }).waitFor();
    await page.getByLabel('Name (letters, digits and dashes)').fill('acme');
    await page.getByLabel('Email domain').fill('acme.example');
    await page.getByLabel('Issuer URL').fill('https://idp.acme.example');
    await page.getByLabel('Client ID').fill('client');
    await page.getByLabel('Client secret').fill('secret');
    await page.getByRole('button', { name: 'Add provider' }).click();
    await expectVisible(page, 'Single sign-on is part of the Business and Enterprise plans.');
    await page.goto(origin);
    await page.waitForURL('**/w/*/templates');
  });

  await journey('two tabs edit one template live and both changes are saved', page, async () => {
    await page.goto(origin);
    await page.waitForURL('**/w/*/templates');
    const workspaceId = new URL(page.url()).pathname.match(/^\/w\/([^/]+)/)?.[1] as string;
    const templateId = await page.evaluate(async (w) => {
      const response = await fetch(`/v1/workspaces/${w}/templates`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ name: 'Live letter' }),
      });
      return ((await response.json()) as { id: string }).id;
    }, workspaceId);
    const editorUrl = `${origin}/w/${workspaceId}/templates/${templateId}/edit`;
    const second = await context.newPage();
    try {
      for (const tab of [page, second]) {
        await tab.goto(editorUrl);
        await tab.waitForFunction(() => document.documentElement.dataset.editorReady === 'true');
      }
      for (const tab of [page, second])
        await tab.locator('[data-testid="live-people"] li').nth(1).waitFor({ timeout: 10_000 });
      const paragraphsBefore = (await draftKinds(page, workspaceId, templateId)).filter(
        (k) => k === 'paragraph',
      ).length;
      await page.getByRole('tab', { name: 'Add' }).click();
      await page.getByRole('button', { name: 'Add Heading' }).click();
      await second.getByRole('tab', { name: 'Outline' }).click();
      await second.getByRole('button', { name: 'Heading: Heading' }).waitFor({ timeout: 10_000 });
      await second.getByRole('tab', { name: 'Add' }).click();
      await second.getByRole('button', { name: 'Add Text' }).click();
      const kinds = () => draftKinds(page, workspaceId, templateId);
      const paragraphs = (list: string[]) => list.filter((k) => k === 'paragraph').length;
      let saved: string[] = [];
      for (let i = 0; i < 50; i++) {
        saved = await kinds();
        if (saved.includes('heading') && paragraphs(saved) > paragraphsBefore) break;
        await page.waitForTimeout(200);
      }
      if (!saved.includes('heading') || paragraphs(saved) <= paragraphsBefore)
        throw new Error(`saved draft: ${JSON.stringify(saved)}`);
      for (const tab of [page, second]) {
        if ((await tab.getByText('Changed elsewhere').count()) > 0)
          throw new Error('save conflict');
      }
    } finally {
      await second.close();
    }
    await page.goto(origin);
    await page.waitForURL('**/w/*/templates');
  });

  await journey('underlines a misspelt word and replaces it with a suggestion', page, async () => {
    await page.goto(origin);
    await page.waitForURL('**/w/*/templates');
    const workspaceId = new URL(page.url()).pathname.match(/^\/w\/([^/]+)/)?.[1] as string;
    const templateId = await page.evaluate(async (w) => {
      const json = { 'content-type': 'application/json' };
      const made = await fetch(`/v1/workspaces/${w}/templates`, {
        method: 'POST',
        headers: json,
        body: JSON.stringify({ name: 'Spelling' }),
      });
      const detail = (await made.json()) as {
        id: string;
        draftRevision: number;
        draft: { sections: { body: unknown[] }[] };
      };
      const draft = detail.draft;
      (draft.sections[0] as { body: unknown[] }).body = [
        { id: 'sp1', t: 'paragraph', runs: [{ r: 'text', text: 'Teh invoice is ready' }] },
      ];
      await fetch(`/v1/workspaces/${w}/templates/${detail.id}/draft`, {
        method: 'PUT',
        headers: json,
        body: JSON.stringify({ template: draft, revision: detail.draftRevision }),
      });
      return detail.id;
    }, workspaceId);
    await page.goto(`${origin}/w/${workspaceId}/templates/${templateId}/edit`);
    await page.waitForFunction(() => document.documentElement.dataset.editorReady === 'true');
    const mark = page.getByTestId('spell-mark');
    await mark.first().waitFor({ timeout: 20_000 });
    if ((await mark.count()) !== 1) throw new Error(`${await mark.count()} words underlined`);
    const box = await mark.first().boundingBox();
    if (!box) throw new Error('no mark box');
    await page.mouse.click(box.x + box.width / 2, box.y - 4);
    const bar = page.getByTestId('spell-bar');
    await bar.getByRole('button', { name: 'The', exact: true }).click();
    await mark.first().waitFor({ state: 'detached' });
    await page.goto(origin);
    await page.waitForURL('**/w/*/templates');
  });

  await journey(
    'sends a contract for signing; one signer types, the other draws',
    page,
    async () => {
      await page.goto(origin);
      await page.waitForURL('**/w/*/templates');
      const workspaceId = new URL(page.url()).pathname.match(/^\/w\/([^/]+)/)?.[1] as string;
      const contract = {
        ...build.template(
          [
            build.section([
              build.heading(1, [build.text('Lease with '), build.field('client')]),
              { id: 'tenant', t: 'signature', field: 'sign.tenant' } as never,
              { id: 'owner', t: 'signature', field: 'sign.owner' } as never,
            ]),
          ],
          { fonts: [{ id: 'body', family: 'Noto Sans', source: 'builtin' as const }] },
        ),
        dataSchema: {
          type: 'object',
          required: ['client'],
          properties: { client: { type: 'string', minLength: 1 } },
        },
      };
      const api = `${origin}/v1/workspaces/${workspaceId}/templates`;
      const created = (await (
        await page.request.post(api, { data: { name: 'Quayside lease', template: contract } })
      ).json()) as { id: string };
      const published = await page.request.post(`${api}/${created.id}/publish`);
      if (!published.ok()) throw new Error(`publish answered ${published.status()}`);
      await page.goto(`${origin}/w/${workspaceId}/templates/${created.id}/fill`);
      await page.getByRole('heading', { name: 'Fill Quayside lease' }).waitFor();
      await page
        .getByRole('form', { name: 'Data for Quayside lease' })
        .getByRole('textbox')
        .first()
        .fill('Ada');
      await page.getByRole('button', { name: 'Send for signing' }).click();
      const send = page.getByRole('region', { name: 'Send for signing' });
      const tenant = send.getByRole('group', { name: 'Signer 1' });
      await tenant.getByLabel('Name', { exact: true }).fill('Tess Tenant');
      await tenant.getByLabel('Email', { exact: true }).fill(`tess-${Date.now()}@example.com`);
      const otto = `otto-${Date.now()}@example.com`;
      const owner = send.getByRole('group', { name: 'Signer 2' });
      await owner.getByLabel('Name', { exact: true }).fill('Otto Owner');
      await owner.getByLabel('Email', { exact: true }).fill(otto);
      await send.getByRole('button', { name: 'Send', exact: true }).click();
      await expectVisible(page, /these are shown only once/);
      const links = await send.getByRole('listitem').filter({ hasText: '/s/ps_' }).allInnerTexts();
      // Signers sign one after another: only the first is asked now.
      if (links.length !== 1) throw new Error(`expected 1 signing link, saw ${links.length}`);
      await expectVisible(page, 'Waiting for signatures');

      // The tenant types a name.
      await page.goto(links[0] as string);
      await expectVisible(page, 'Hello Tess Tenant.');
      await axeOn(page, 'body', 'signing page');
      const first = page.getByRole('form', { name: 'Sign the document' });
      await first.getByLabel('Your name').fill('Tess Tenant');
      await first.getByLabel(/I agree to sign this document electronically/).check();
      await first.getByRole('button', { name: 'Sign', exact: true }).click();
      await expectVisible(page, /You have signed/);

      // The owner is asked next, by mail (mocked until launch), and draws a signature.
      let ownerLink: string | undefined;
      for (let i = 0; i < 40 && !ownerLink; i += 1) {
        const sent = (await (
          await page.request.get(`${origin}/v1/dev/mail?to=${encodeURIComponent(otto)}`)
        ).json()) as { text: string }[];
        ownerLink = /https?:\/\/\S+\/s\/ps_[A-Za-z0-9_-]+/.exec(sent[0]?.text ?? '')?.[0];
        if (!ownerLink) await page.waitForTimeout(250);
      }
      if (!ownerLink) throw new Error('the owner got no signing mail');
      await page.goto(ownerLink);
      await expectVisible(page, 'Hello Otto Owner.');
      const second = page.getByRole('form', { name: 'Sign the document' });
      await second.getByRole('radio', { name: 'Draw' }).click();
      const pad = second.getByLabel('Draw your signature here');
      const box = await pad.boundingBox();
      if (!box) throw new Error('no signature pad');
      await page.mouse.move(box.x + box.width * 0.1, box.y + box.height * 0.7);
      await page.mouse.down();
      for (let i = 1; i <= 8; i += 1) {
        await page.mouse.move(
          box.x + box.width * (0.1 + i * 0.1),
          box.y + box.height * (i % 2 ? 0.3 : 0.7),
        );
      }
      await page.mouse.up();
      await second.getByLabel(/I agree to sign this document electronically/).check();
      await second.getByRole('button', { name: 'Sign', exact: true }).click();
      await expectVisible(page, /Everyone has signed/);
      const signed = await page.request.get(
        `${origin}/v1/public/signing/${ownerLink.split('/s/')[1]}/pdf`,
      );
      if (signed.status() !== 200 || (await signed.body()).byteLength < 1000) {
        throw new Error(`signed PDF answered ${signed.status()}`);
      }

      await page.goto(`${origin}/w/${workspaceId}/templates/${created.id}/fill`);
      await expectVisible(page, 'Signed by everyone');
      await page.goto(origin);
      await page.waitForURL('**/w/*/templates');
    },
  );

  await journey(
    'reads records through a data connector and tries it on a template',
    page,
    async () => {
      const port = freePort();
      const sheet = Bun.serve({
        port,
        hostname: '127.0.0.1',
        fetch: () =>
          new Response('name,city\nAda,London\nBo,Oslo\n', {
            headers: { 'content-type': 'text/csv' },
          }),
      });
      try {
        await page.goto(origin);
        await page.waitForURL('**/w/*/templates');
        const workspaceId = new URL(page.url()).pathname.match(/^\/w\/([^/]+)/)?.[1] as string;
        const letter = {
          ...build.template(
            [build.section([build.heading(1, [build.text('Dear '), build.field('name')])])],
            { fonts: [{ id: 'body', family: 'Noto Sans', source: 'builtin' as const }] },
          ),
          dataSchema: {
            type: 'object',
            required: ['name'],
            properties: { name: { type: 'string' }, city: { type: 'string' } },
          },
        };
        const api = `${origin}/v1/workspaces/${workspaceId}/templates`;
        const created = (await (
          await page.request.post(api, { data: { name: 'Mailmerge letter', template: letter } })
        ).json()) as { id: string };
        await page.request.post(`${api}/${created.id}/publish`);
        await page.request.put(`${api}/${created.id}/environments/production`, {
          data: { version: 1 },
        });

        await page.getByRole('link', { name: 'Data connectors' }).click();
        await page.getByRole('heading', { name: 'Data connectors' }).waitFor();
        await page.getByRole('button', { name: 'New connector' }).click();
        const dialog = page.getByRole('dialog', { name: 'New data connector' });
        await dialog.getByLabel('Kind').selectOption('link');
        await dialog.getByLabel('Name', { exact: true }).fill('Letters sheet');
        await dialog
          .getByLabel('Link', { exact: true })
          .fill(`http://127.0.0.1:${port}/people.csv`);
        await axeOn(page, '[role="dialog"]', 'new data connector dialog');
        await dialog.getByRole('button', { name: 'Create connector' }).click();
        await dialog.waitFor({ state: 'detached' });
        await page.getByRole('button', { name: 'Try it' }).click();
        const tryIt = page.getByRole('dialog', { name: 'Try Letters sheet' });
        await tryIt.getByLabel('Template').selectOption({ label: 'Mailmerge letter' });
        await tryIt.getByRole('button', { name: 'Read', exact: true }).click();
        await tryIt.getByText('2 records read.').waitFor();
        await tryIt.getByText('city → city').waitFor();
        await tryIt.getByRole('button', { name: 'Close' }).first().click();
        await expectVisible(page, 'Web link');
      } finally {
        sheet.stop(true);
      }
      await page.goto(origin);
      await page.waitForURL('**/w/*/templates');
    },
  );

  await journey('shares a template on the marketplace and installs a copy', page, async () => {
    await page.goto(origin);
    await page.waitForURL('**/w/*/templates');
    const workspaceId = new URL(page.url()).pathname.match(/^\/w\/([^/]+)/)?.[1] as string;
    const api = `${origin}/v1/workspaces/${workspaceId}/templates`;
    const name = `Harbour award ${Date.now().toString(36)}`;
    const created = (await (
      await page.request.post(api, {
        data: {
          name,
          template: build.template(
            [build.section([build.heading(1, [build.text('Award for excellence')])])],
            { fonts: [{ id: 'body', family: 'Noto Sans', source: 'builtin' as const }] },
          ),
        },
      })
    ).json()) as { id: string };
    await page.request.post(`${api}/${created.id}/publish`);
    await page.goto(`${origin}/w/${workspaceId}/templates/${created.id}`);
    await page.getByRole('heading', { name: 'Marketplace' }).waitFor();
    await page.getByRole('button', { name: 'List on the marketplace' }).click();
    const form = page.getByRole('form', { name: 'Marketplace listing' });
    await form.getByLabel('Category').selectOption('certificates');
    await form.getByLabel('One line about it').fill('A plain award with one big heading.');
    await form.getByLabel(/owns this design/).check();
    await form.getByRole('button', { name: 'List on the marketplace' }).click();
    await expectVisible(page, /Version 1 · 0 installs/);

    await page.getByRole('link', { name: 'Marketplace' }).click();
    await page.getByRole('heading', { name: 'Marketplace' }).waitFor();
    await page.getByLabel('Search', { exact: true }).fill(name);
    await page.getByRole('button', { name: 'Find' }).click();
    const card = page.getByRole('listitem').filter({ hasText: name });
    await card.waitFor();
    const picture = card.getByRole('img', { name: `First page of ${name}` });
    await page.waitForFunction(
      (img) => (img as HTMLImageElement).complete && (img as HTMLImageElement).naturalWidth > 100,
      await picture.elementHandle(),
    );
    await axeOn(page, 'main', 'marketplace');
    await card.getByRole('button', { name: `Install ${name}` }).click();
    await page.waitForURL(
      (url) => /\/templates\/[^/]+$/.test(url.pathname) && !url.pathname.endsWith(created.id),
    );
    await page.getByRole('heading', { name, exact: true }).waitFor();
    await page.goto(origin);
    await page.waitForURL('**/w/*/templates');
  });

  await journey('signs out and back in', page, async () => {
    await page.getByRole('button', { name: /^Account:/ }).click();
    await page.getByRole('menuitem', { name: 'Sign out' }).click();
    await page.waitForURL('**/sign-in');
    await page.goto(`${origin}/`);
    await page.waitForURL('**/sign-in');
    await page.getByLabel('Email', { exact: true }).fill(email);
    await page.getByLabel('Password', { exact: true }).fill('wrong password here');
    await page.getByRole('button', { name: 'Sign in', exact: true }).click();
    await page.getByRole('alert').waitFor();
    await page.getByLabel('Password', { exact: true }).fill('correct horse battery staple');
    await page.getByRole('button', { name: 'Sign in', exact: true }).click();
    await page.waitForURL('**/w/*/templates');
    await expectVisible(page, 'Offer letter 2027');
  });

  if (errors.length > 0)
    results.push({ name: 'no errors in the page', ok: false, error: errors.join('; ') });
  await context.close();
} finally {
  await browser.close();
  web.stop(true);
  fontLibrary.stop(true);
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
