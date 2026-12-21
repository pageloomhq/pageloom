// The page shell for the marketing site: header, footer, and relative links (adr/0211).
import { escapeHtml } from '@pageloom/docs/markdown';
import { relativeUrl } from '@pageloom/docs/site';

export interface SitePage {
  /** Site path without slashes at either end ('' is the home page). */
  path: string;
  title: string;
  description: string;
  body: string;
  /** Page-specific script file at the site root, such as `pricing.js`. */
  script?: string;
}

const NAV: [string, string][] = [
  ['/templates', 'Templates'],
  ['/pricing', 'Pricing'],
  ['/docs', 'Docs'],
  ['/compare/puppeteer-alternative', 'Compare'],
  ['/trust', 'Trust'],
];

const FOOT: [string, [string, string][]][] = [
  [
    'Product',
    [
      ['/templates', 'Template gallery'],
      ['/pricing', 'Pricing'],
      ['/self-hosting', 'Self-hosting'],
      ['/status', 'Status'],
    ],
  ],
  [
    'Developers',
    [
      ['/docs', 'Docs'],
      ['/docs/reference/api', 'API reference'],
      ['/compare/puppeteer-alternative', 'Puppeteer alternative'],
      ['/compare/html-to-pdf-without-chrome', 'HTML to PDF without Chrome'],
    ],
  ],
  [
    'Company',
    [
      ['/trust', 'Trust centre'],
      ['/legal/terms', 'Terms (draft)'],
      ['/legal/privacy', 'Privacy (draft)'],
      ['/legal/dpa', 'Data processing (draft)'],
      ['/legal/acceptable-use', 'Acceptable use (draft)'],
    ],
  ],
];

export function renderPage(page: SitePage): string {
  const link = (href: string) => escapeHtml(relativeUrl(page.path, href));
  const current = (href: string) =>
    page.path === href.slice(1) || page.path.startsWith(`${href.slice(1)}/`)
      ? ' aria-current="page"'
      : '';
  const root = relativeUrl(page.path, '/');
  const html = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(page.title)}</title>
<meta name="description" content="${escapeHtml(page.description)}">
<link rel="stylesheet" href="${root}site.css">
${page.script ? `<script src="${root}${page.script}" defer></script>\n` : ''}</head>
<body>
<a class="skip" href="#main">Skip to content</a>
<header class="top"><div class="bar">
<a class="brand" href="${link('/')}">Pageloom</a>
<nav aria-label="Main"><ul>${NAV.map(([h, t]) => `<li><a href="${link(h)}"${current(h)}>${t}</a></li>`).join('')}</ul></nav>
<a class="button small" href="${link('/docs/start/getting-started')}">Get started</a>
</div></header>
<main id="main">
${page.body}
</main>
<footer class="foot"><div class="cols">${FOOT.map(
    ([h, items]) =>
      `<div><h2>${h}</h2><ul>${items.map(([href, t]) => `<li><a href="${link(href)}">${t}</a></li>`).join('')}</ul></div>`,
  ).join('')}</div>
<p class="fine">Pageloom · PDFs from templates and data, without a browser.</p></footer>
</body>
</html>
`;
  return html.replace(/href="\/([^"]*)"/g, (_, p: string) => `href="${link(`/${p}`)}"`);
}

/** Internal links in a page (site paths), for the link checker. */
export function internalLinks(page: SitePage, html: string): string[] {
  const out: string[] = [];
  const base = page.path ? page.path.split('/') : [];
  for (const m of html.matchAll(/href="([^"#]*)(#[^"]*)?"/g)) {
    const href = m[1] as string;
    if (!href || /^(https?:|mailto:)/.test(href)) continue;
    const parts = [...base];
    for (const p of href.split('/')) {
      if (p === '..') parts.pop();
      else if (p && p !== '.') parts.push(p);
    }
    out.push(parts.join('/'));
  }
  return out;
}
