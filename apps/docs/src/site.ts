// Builds the developer docs site as static files (ADR 0194). Pure: the build script reads the
// sources and writes what this returns, so tests check the whole site in memory.
import { ERROR_CODES } from '@pageloom/core';
import { SITE_CSS, SITE_JS } from './assets';
import { escapeHtml, type Heading, renderMarkdown, slug } from './markdown';
import { type OpenApi, referenceGroups, renderGroup } from './reference';

export interface PageSource {
  /** Site path without slashes at either end, such as `tutorials/first-pdf` ('' is the home page). */
  path: string;
  section: string;
  markdown: string;
  /** Repo path of the source file, used to rewrite its relative links. */
  file: string;
}

export interface SiteInput {
  pages: PageSource[];
  openapi: OpenApi;
  /** Repo file → site path, for links between repo Markdown files. */
  aliases: Record<string, string>;
  /** Links to repo files that are not site pages go to the repository. */
  repoUrl: string;
}

export interface SiteOutput {
  files: Map<string, string>;
  /** Broken internal links as `page: target`; the build fails when there are any. */
  problems: string[];
}

interface Page {
  path: string;
  section: string;
  title: string;
  body: string;
  headings: Heading[];
  links: string[];
}

const STATIC_FILES = new Set(['reference/api/openapi.json']);
const SECTIONS = ['Start', 'Tutorials', 'Guides', 'Reference'];

/** A relative URL from one page's folder to another page, so the site works under any base path. */
export function relativeUrl(from: string, to: string): string {
  const [target, hash] = to.split('#') as [string, string | undefined];
  const fromParts = from ? from.split('/') : [];
  const toParts = target
    .replace(/^\/|\/$/g, '')
    .split('/')
    .filter(Boolean);
  let same = 0;
  while (same < fromParts.length && same < toParts.length && fromParts[same] === toParts[same])
    same++;
  const up = '../'.repeat(fromParts.length - same);
  const down = toParts.slice(same).join('/');
  const file = /\.[a-z]+$/.test(down);
  const url = `${up}${down}${down && !file ? '/' : ''}` || './';
  return hash !== undefined ? `${url}#${hash}` : url;
}

function joinRepo(file: string, href: string): string {
  const parts = file.split('/').slice(0, -1);
  for (const p of href.split('/')) {
    if (p === '..') parts.pop();
    else if (p !== '.' && p !== '') parts.push(p);
  }
  return parts.join('/');
}

export function buildSite(input: SiteInput): SiteOutput {
  const pages: Page[] = [];
  for (const src of input.pages) {
    const rewrite = (href: string): string => {
      if (/^(https?:|mailto:|#|\/)/.test(href)) return href;
      const [file, hash] = href.split('#') as [string, string | undefined];
      const repo = joinRepo(src.file, file);
      const site = input.aliases[repo];
      if (site !== undefined) return `/${site}${hash ? `#${hash}` : ''}`;
      return `${input.repoUrl}/blob/main/${repo}${hash ? `#${hash}` : ''}`;
    };
    const r = renderMarkdown(src.markdown, { link: rewrite });
    pages.push({
      path: src.path,
      section: src.section,
      title: r.title || src.path,
      body: r.html,
      headings: r.headings,
      links: r.links,
    });
  }

  const groups = referenceGroups(input.openapi);
  pages.push({
    path: 'reference/api',
    section: 'Reference',
    title: 'API reference',
    body: `<h1 id="api-reference">API reference</h1><p>Every endpoint, grouped by what it works on. The same reference is served by the API at <code>/docs</code>, and the machine-readable file is <a href="openapi.json">openapi.json</a>.</p><ul class="groups">${groups
      .map(
        (g) =>
          `<li><a href="${g.id}/">${escapeHtml(g.tag)}</a> <span class="count">${g.operations.length}</span></li>`,
      )
      .join('')}</ul>`,
    headings: [],
    links: [],
  });
  for (const g of groups) {
    pages.push({
      path: `reference/api/${g.id}`,
      section: 'API',
      title: `${g.tag} · API reference`,
      body: renderGroup(input.openapi, g),
      headings: g.operations.map((o) => ({
        level: 2,
        text: `${o.method.toUpperCase()} ${o.path}`,
        id: o.id,
      })),
      links: [],
    });
  }
  pages.push(errorPage());

  const byPath = new Map(pages.map((p) => [p.path, p]));
  const problems: string[] = [];
  for (const p of pages) {
    for (const link of p.links) {
      if (!link.startsWith('/') && !link.startsWith('#')) continue;
      const [target, hash] = link.split('#') as [string, string | undefined];
      const path = link.startsWith('#') ? p.path : target.replace(/^\/|\/$/g, '');
      if (STATIC_FILES.has(path)) continue;
      const page = byPath.get(path);
      if (!page) problems.push(`${p.path || '(home)'}: ${link}`);
      else if (hash && !page.headings.some((h) => h.id === hash))
        problems.push(`${p.path || '(home)'}: ${link} (no such heading)`);
    }
  }

  const files = new Map<string, string>();
  for (const p of pages) {
    const html = layout(p, pages).replace(
      /href="(\/[^"]*)"/g,
      (_, href: string) => `href="${escapeHtml(relativeUrl(p.path, href))}"`,
    );
    files.set(p.path ? `${p.path}/index.html` : 'index.html', html);
  }
  files.set('reference/api/openapi.json', JSON.stringify(input.openapi, null, 2));
  files.set('site.css', SITE_CSS);
  files.set('site.js', SITE_JS);
  files.set(
    'search.json',
    JSON.stringify(
      pages.map((p) => ({
        t: p.title,
        u: p.path ? `${p.path}/` : '',
        h: p.headings.filter((h) => h.level <= 3).map((h) => [h.text, h.id]),
      })),
    ),
  );
  files.set('404.html', layout({ ...notFound, path: '' }, pages));
  return { files, problems };
}

const notFound: Page = {
  path: '',
  section: '',
  title: 'Page not found',
  body: '<h1>Page not found</h1><p>That page has moved or never existed. <a href="/">Go to the docs home</a>.</p>',
  headings: [],
  links: [],
};

function errorPage(): Page {
  const byPrefix = new Map<string, [string, string][]>();
  for (const [code, message] of Object.entries(ERROR_CODES)) {
    const prefix = code.split('.')[0] as string;
    const list = byPrefix.get(prefix) ?? [];
    list.push([code, message]);
    byPrefix.set(prefix, list);
  }
  const headings: Heading[] = [];
  const parts = [
    '<h1 id="error-codes">Error codes</h1>',
    '<p>Validation and layout problems carry a stable <code>code</code>, a <code>path</code> into the template or data, a <code>message</code> and the <code>stage</code> that found it. Codes never change; messages may. API errors such as <code>DATA_INVALID</code> list these problems in <code>details.errors</code>; see <a href="/start/getting-started#8-errors-retries-and-idempotency">Errors, retries and idempotency</a>.</p>',
  ];
  for (const [prefix, list] of byPrefix) {
    const id = slug(prefix);
    headings.push({ level: 2, text: prefix, id });
    parts.push(
      `<h2 id="${id}"><code>${escapeHtml(prefix)}.*</code></h2><div class="table"><table><thead><tr><th>Code</th><th>Meaning</th></tr></thead><tbody>${list
        .map(
          ([c, m]) =>
            `<tr><td id="${escapeHtml(c)}"><code>${escapeHtml(c)}</code></td><td>${escapeHtml(m)}</td></tr>`,
        )
        .join('')}</tbody></table></div>`,
    );
  }
  return {
    path: 'reference/errors',
    section: 'Reference',
    title: 'Error codes',
    body: parts.join('\n'),
    headings,
    links: ['/start/getting-started#8-errors-retries-and-idempotency'],
  };
}

function layout(page: Page, pages: Page[]): string {
  const nav = SECTIONS.map((section) => {
    const items = pages.filter((p) => p.section === section);
    if (!items.length) return '';
    return `<h2>${section}</h2><ul>${items
      .map(
        (p) =>
          `<li><a href="/${p.path}"${p.path === page.path ? ' aria-current="page"' : ''}>${escapeHtml(shortTitle(p.title))}</a></li>`,
      )
      .join('')}</ul>`;
  }).join('');
  const toc = page.headings.filter((h) => h.level === 2);
  const tocHtml =
    toc.length > 2 && page.section !== 'API'
      ? `<nav class="toc" aria-label="On this page"><h2>On this page</h2><ul>${toc
          .map((h) => `<li><a href="#${h.id}">${escapeHtml(h.text)}</a></li>`)
          .join('')}</ul></nav>`
      : '';
  const root = relativeUrl(page.path, '/');
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(page.title)} · Pageloom docs</title>
<link rel="stylesheet" href="${root}site.css">
<script src="${root}site.js" defer></script>
</head>
<body data-root="${root}">
<a class="skip" href="#main">Skip to content</a>
<header class="top"><a class="brand" href="/">Pageloom <span>docs</span></a>
<label class="search"><span class="sr">Search the docs</span><input type="search" id="search" placeholder="Search" autocomplete="off" aria-controls="results"></label>
<ul id="results" role="listbox" hidden></ul></header>
<div class="wrap">
<nav class="side" aria-label="Docs">${nav}</nav>
<main id="main">${page.body}</main>
${tocHtml}
</div>
<footer class="foot"><p>Pageloom · <a href="/reference/api">API reference</a> · <a href="https://github.com/pageloomhq/pageloom">Source</a></p></footer>
</body>
</html>
`;
}

function shortTitle(title: string): string {
  const t = title.replace(/^Pageloom API: /, '').replace(/^Tutorial: /, '');
  return t.charAt(0).toUpperCase() + t.slice(1);
}
