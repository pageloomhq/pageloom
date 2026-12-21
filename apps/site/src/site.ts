// Builds the marketing site as static files (adr/0211). Pure, like the docs build: the script
// supplies the sources and writes what this returns.
import { renderMarkdown } from '@pageloom/docs/markdown';
import { SITE_CSS, SITE_JS } from './assets';
import { type GalleryLayout, galleryIndex, galleryPage } from './gallery';
import { homePage } from './home';
import { internalLinks, renderPage, type SitePage } from './layout';
import { pricingPage } from './pricing';
import { type Incident, STATUS_JS, statusPage } from './status';

export interface MarketingInput {
  layouts: GalleryLayout[];
  /** Comparison and use-case pages in Markdown, by site path. */
  articles: { path: string; file: string; markdown: string; description: string }[];
  llmsTxt: string;
  incidents: Incident[];
  /** Paths that other builds put in the same folder (the docs, sample PDFs), for the link checker. */
  external: ReadonlySet<string>;
}

export function buildMarketing(input: MarketingInput): {
  files: Map<string, string>;
  problems: string[];
} {
  const pages: SitePage[] = [
    homePage(),
    pricingPage(),
    galleryIndex(input.layouts),
    statusPage(input.incidents),
  ];
  for (const l of input.layouts) pages.push(galleryPage(l));
  for (const a of input.articles) {
    const r = renderMarkdown(a.markdown, { link: (href) => articleLink(a.file, href) });
    pages.push({
      path: a.path,
      title: `${r.title} · Pageloom`,
      description: a.description,
      body: `<article class="prose"><div class="inner">${r.html}</div></article>`,
    });
  }

  const files = new Map<string, string>();
  const problems: string[] = [];
  const known = new Set([...pages.map((p) => p.path), ...input.external]);
  for (const page of pages) {
    const html = renderPage(page);
    files.set(page.path ? `${page.path}/index.html` : 'index.html', html);
    for (const target of internalLinks(page, html)) {
      if (!known.has(target) && !/\.(css|js|txt)$/.test(target)) {
        problems.push(`${page.path || '(home)'}: ${target}`);
      }
    }
  }
  files.set(
    '404.html',
    renderPage({
      path: '',
      title: 'Page not found · Pageloom',
      description: 'This page does not exist.',
      body: '<section class="page-head"><div class="inner"><h1>Page not found</h1><p>That page has moved or never existed. <a href="/">Go home</a>.</p></div></section>',
    }),
  );
  files.set('site.css', SITE_CSS);
  files.set('pricing.js', SITE_JS);
  files.set('status.js', STATUS_JS);
  files.set('llms.txt', input.llmsTxt);
  files.set('robots.txt', 'User-agent: *\nAllow: /\n');
  return { files, problems };
}

const REPO = 'https://github.com/pageloomhq/pageloom/blob/main/';
/** Repo files that are docs pages; other repo-relative links go to GitHub. */
const DOCS_PAGES: Record<string, string> = {
  'packages/print/README.md': '/docs/guides/print-package',
  'docs/self-hosting.md': '/docs/guides/self-hosting',
  'docs/api/README.md': '/docs/start/getting-started',
};

function articleLink(file: string, href: string): string {
  if (href.startsWith(REPO)) return DOCS_PAGES[href.slice(REPO.length)] ?? href;
  if (/^(https?:|mailto:|#|\/)/.test(href)) return href;
  const parts = file.split('/').slice(0, -1);
  const [path, hash] = href.split('#') as [string, string | undefined];
  for (const p of path.split('/')) {
    if (p === '..') parts.pop();
    else if (p && p !== '.') parts.push(p);
  }
  const repo = parts.join('/');
  return (DOCS_PAGES[repo] ?? `${REPO}${repo}`) + (hash ? `#${hash}` : '');
}
