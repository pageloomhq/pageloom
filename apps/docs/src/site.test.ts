import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { ALIASES, PAGES, REPO_URL } from './pages';
import { referenceGroups } from './reference';
import { buildSite, relativeUrl } from './site';

const root = join(import.meta.dir, '../../..');
const openapi = JSON.parse(readFileSync(join(root, 'docs/api/openapi.json'), 'utf8'));
const pages = PAGES.map((p) => ({ ...p, markdown: readFileSync(join(root, p.file), 'utf8') }));
const site = buildSite({ pages, openapi, aliases: ALIASES, repoUrl: REPO_URL });

describe('docs site', () => {
  test('has no broken internal links or anchors', () => {
    expect(site.problems).toEqual([]);
  });

  test('every page has a title, one h1 and the skip link', () => {
    for (const [path, html] of site.files) {
      if (!path.endsWith('.html')) continue;
      expect(html).toMatch(/<title>[^<]+ · Pageloom docs<\/title>/);
      expect(html.match(/<h1[ >]/g)?.length).toBe(1);
      expect(html).toContain('<a class="skip" href="#main">');
    }
  });

  test('every public API operation is in the reference', () => {
    let count = 0;
    for (const [path, item] of Object.entries(openapi.paths as Record<string, object>)) {
      for (const method of Object.keys(item)) {
        const op = (item as Record<string, { tags?: string[]; hide?: boolean }>)[method];
        if (!op || op.hide || op.tags?.[0] === 'Auth: Admin') continue;
        const group = referenceGroups(openapi).find((g) => g.tag === (op.tags?.[0] ?? 'Other'));
        expect(group).toBeDefined();
        const html = site.files.get(`reference/api/${group?.id}/index.html`) as string;
        expect(html).toContain(`<code>${path}</code>`);
        count++;
      }
    }
    expect(count).toBeGreaterThan(100);
    expect(site.files.get('reference/api/auth-admin/index.html')).toBeUndefined();
  });

  test('links are relative, so the site works under any base path', () => {
    const html = site.files.get('tutorials/first-template/index.html') as string;
    expect(html).not.toMatch(/href="\/[^/]/);
    expect(html).toContain('href="../../start/getting-started/"');
  });

  test('repo links outside the site go to the repository', () => {
    const html = site.files.get('guides/self-hosting/index.html') as string;
    expect(html).not.toMatch(/href="\.\.\/[^"]*\.md"/);
  });

  test('the error page lists every code', () => {
    const html = site.files.get('reference/errors/index.html') as string;
    expect(html).toContain('id="data.required"');
  });

  test('search index covers every page', () => {
    const index = JSON.parse(site.files.get('search.json') as string) as { u: string }[];
    expect(index.map((p) => p.u)).toContain('tutorials/e-invoices/');
  });
});

describe('relativeUrl', () => {
  test.each([
    ['', '/', './'],
    ['', '/start/concepts', 'start/concepts/'],
    ['start/concepts', '/start/getting-started#keys', '../getting-started/#keys'],
    ['reference/api/jobs', '/', '../../../'],
    ['start/getting-started', '/reference/api/openapi.json', '../../reference/api/openapi.json'],
  ])('%s → %s', (from, to, want) => {
    expect(relativeUrl(from, to)).toBe(want);
  });
});
