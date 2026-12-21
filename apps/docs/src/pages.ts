// The docs site's pages, in navigation order. Files are repo-relative; some are shared with the
// repository (the getting-started guide, the self-hosting guide, the print package readme).

export const PAGES: { path: string; section: string; file: string }[] = [
  { path: '', section: 'Home', file: 'apps/docs/content/index.md' },
  { path: 'start/getting-started', section: 'Start', file: 'docs/api/README.md' },
  { path: 'start/concepts', section: 'Start', file: 'apps/docs/content/start/concepts.md' },
  {
    path: 'tutorials/first-template',
    section: 'Tutorials',
    file: 'apps/docs/content/tutorials/first-template.md',
  },
  {
    path: 'tutorials/html-to-pdf',
    section: 'Tutorials',
    file: 'apps/docs/content/tutorials/html-to-pdf.md',
  },
  {
    path: 'tutorials/bulk-from-spreadsheet',
    section: 'Tutorials',
    file: 'apps/docs/content/tutorials/bulk-from-spreadsheet.md',
  },
  {
    path: 'tutorials/webhooks-and-delivery',
    section: 'Tutorials',
    file: 'apps/docs/content/tutorials/webhooks-and-delivery.md',
  },
  {
    path: 'tutorials/public-forms',
    section: 'Tutorials',
    file: 'apps/docs/content/tutorials/public-forms.md',
  },
  {
    path: 'tutorials/e-invoices',
    section: 'Tutorials',
    file: 'apps/docs/content/tutorials/e-invoices.md',
  },
  { path: 'guides/print-package', section: 'Guides', file: 'packages/print/README.md' },
  { path: 'guides/self-hosting', section: 'Guides', file: 'docs/self-hosting.md' },
  { path: 'guides/no-code', section: 'Guides', file: 'apps/docs/content/guides/no-code.md' },
  { path: 'guides/pdf-tools', section: 'Guides', file: 'apps/docs/content/guides/pdf-tools.md' },
  { path: 'guides/redaction', section: 'Guides', file: 'apps/docs/content/guides/redaction.md' },
  {
    path: 'guides/word-export',
    section: 'Guides',
    file: 'apps/docs/content/guides/word-export.md',
  },
  { path: 'guides/text-wrap', section: 'Guides', file: 'apps/docs/content/guides/text-wrap.md' },
  { path: 'guides/ruby', section: 'Guides', file: 'apps/docs/content/guides/ruby.md' },
  {
    path: 'guides/e-signature',
    section: 'Guides',
    file: 'apps/docs/content/guides/e-signature.md',
  },
  {
    path: 'guides/data-connectors',
    section: 'Guides',
    file: 'apps/docs/content/guides/data-connectors.md',
  },
  {
    path: 'guides/marketplace',
    section: 'Guides',
    file: 'apps/docs/content/guides/marketplace.md',
  },
];

/** Repo files that are site pages or files, so links between them stay on the site. */
export const ALIASES: Record<string, string> = {
  'docs/api/openapi.json': 'reference/api/openapi.json',
  ...Object.fromEntries(PAGES.map((p) => [p.file, p.path])),
};

export const REPO_URL = 'https://github.com/pageloomhq/pageloom';
