// A headless Chromium that can load only the files it is given.
import { chromium, type Page } from 'playwright-core';

export interface ServedFile {
  type: string;
  body: string | Uint8Array;
}

// HTTPS, so that the page is a secure context and has `crypto.subtle`.
const ORIGIN = 'https://pageloom.test';

/**
 * Opens `/` of an origin that exists only in the browser. Requests for anything else fail, so no
 * network is used. Install the browser with `bun run browser:install`.
 */
export async function withPage<T>(
  files: ReadonlyMap<string, ServedFile>,
  use: (page: Page) => Promise<T>,
): Promise<T> {
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage();
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(String(error)));
    await page.route('**/*', async (route) => {
      const url = new URL(route.request().url());
      const file = url.origin === ORIGIN ? files.get(url.pathname) : undefined;
      if (!file) return route.abort();
      const body = typeof file.body === 'string' ? file.body : Buffer.from(file.body);
      await route.fulfill({ contentType: file.type, body });
    });
    await page.goto(`${ORIGIN}/`);
    try {
      return await use(page);
    } catch (error) {
      if (errors.length === 0) throw error;
      throw new Error(`the page failed: ${errors.join('; ')}`, { cause: error });
    }
  } finally {
    await browser.close();
  }
}

export type { Page } from 'playwright-core';
/** The pinned Chromium driver, for checks that serve their own pages (such as the studio bench). */
export { chromium } from 'playwright-core';
