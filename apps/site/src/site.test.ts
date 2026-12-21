import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { PAGES } from '@pageloom/docs/pages';
import { PLAN_OFFERS } from '@pageloom/pricing';
import { starters } from '@pageloom/templates';
import { ARTICLES } from './articles';
import { galleryLayouts } from './gallery';
import { money } from './money';
import { buildMarketing } from './site';

const root = join(import.meta.dir, '../../..');
const layouts = galleryLayouts(starters(), () => [{ set: 'short', pages: 1 }]);
const external = new Set([
  'docs',
  'docs/reference/api',
  ...PAGES.map((p) => (p.path ? `docs/${p.path}` : 'docs')),
  ...starters().map((s) => `templates/samples/${s.id}-short.pdf`),
]);
const site = buildMarketing({
  layouts,
  articles: ARTICLES.map((a) => ({ ...a, markdown: readFileSync(join(root, a.file), 'utf8') })),
  llmsTxt: 'llms',
  external,
});

describe('marketing site', () => {
  test('has no broken internal links', () => {
    expect(site.problems).toEqual([]);
  });

  test('every page has a title, a description, one h1 and the skip link', () => {
    for (const [path, html] of site.files) {
      if (!path.endsWith('.html')) continue;
      expect(html).toMatch(/<title>[^<]+<\/title>/);
      expect(html).toMatch(/<meta name="description" content="[^"]{20,}">/);
      expect(html.match(/<h1[ >]/g)?.length).toBe(1);
      expect(html).toContain('<a class="skip" href="#main">');
      expect(html).not.toMatch(/href="\/[^/]/);
    }
  });

  test('pricing shows the price list the API charges, in every currency', () => {
    const html = site.files.get('pricing/index.html') as string;
    expect(html).toContain(money(PLAN_OFFERS.pro.monthly.USD, 'USD'));
    expect(html).toContain(`data-inr="${money(PLAN_OFFERS.pro.monthly.INR, 'INR')}"`);
    expect(html).toContain(`data-eur="${money(PLAN_OFFERS.pro.monthly.EUR * 10, 'EUR')}"`);
  });

  test('the gallery has a page for every layout and links every starter', () => {
    const index = site.files.get('templates/index.html') as string;
    for (const l of layouts) expect(index).toContain(`href="${l.layout}/"`);
    for (const s of starters()) {
      const page = site.files.get(`templates/${s.layout}/index.html`) as string;
      expect(page).toContain(`samples/${s.id}-short.pdf`);
    }
  });

  test('comparison pages send repo links to GitHub or the docs', () => {
    const html = site.files.get('compare/puppeteer-alternative/index.html') as string;
    expect(html).toContain(
      'https://github.com/pageloomhq/pageloom/blob/main/packages/print/MIGRATING.md',
    );
  });
});

test('every legal page is marked as a draft that is not in force', () => {
  const legal = [...site.files.keys()].filter((p) => p.startsWith('legal/'));
  expect(legal.length).toBe(4);
  for (const path of legal) {
    expect(site.files.get(path)).toContain('<strong>Draft, not in force.</strong>');
  }
});

describe('money', () => {
  test('whole amounts have no decimals', () => {
    expect(money(79_00, 'USD')).toBe('$79');
    expect(money(5_999_00, 'INR')).toBe('₹5,999');
    expect(money(1_250, 'GBP')).toBe('£12.50');
  });
});
