# 0145. HTML templates and raw HTML in the API

- Status: accepted
- Date: 2026-12-18

## Context

Build item 3.9 (HTML spec milestone N5): HTML templates with `{{}}` placeholders, versioned, validated
and billed like designed templates, plus raw HTML to PDF. The native HTML renderer (N0 to N4) and its
data templates (adr/0106) already exist in `@pageloom/print`.

## Decision

- **An HTML template** is stored in the same `template` and `template_version` rows as a designed one:
  JSON with `kind: 'html'` and the layout options of `@pageloom/print` (`html`, `css`, `baseUrl`,
  `page`, `header`, `footer`, `firstPage`, `evenPages`, `lastPage`, `pageNumbers`, `variables`,
  `toc`, `bookmarks`, `watermark`, `images`, `math`, `metadata`) and an optional `dataSchema`.
  Output options (PDF/A, passwords, signatures), files (`prepend`, `append`, `attachments`),
  `resources`, `limits` and `debug` are refused (`html.option_not_allowed`): output comes from the
  render profile, fonts from the workspace, images from the preparation stage. At most 5 MB. The
  document is checked once without data when saved (`printTemplate`); keys are stored in a fixed
  order. The template summary gains `kind` (`designed` or `html`). Publishing records the engine
  version with no plugin list (blocks are made per record) and the SHA-256 of the stored JSON.
- **Rendering:** for each record, `printTemplate` fills the placeholders (Pageloom's own expressions,
  escaped by default) and turns HTML and CSS into a v2 template; then it goes through the
  preparation stage (adr/0143), render, page limit, test mark and billing exactly as a designed
  template. `asset:<id>` sources read the workspace's image assets; remote images go through
  `safeFetch` with the 24-hour cache; data URLs and WebP, AVIF, TIFF, BMP and GIF pictures are
  cleaned (adr/0142). CSS `font-family` may name the bundled families and the workspace's fonts
  (adr/0144). A missing image is a 422 `IMAGE_REJECTED` with path `html`, never billed.
- **Skipped features** (`html.unsupported`) and missing values are listed: in the dry run's
  `warnings`, and on a PDF response in the `x-pageloom-warnings` header (URI-encoded JSON, at most
  20 entries and 4,000 characters).
- **Raw HTML:** `POST /v1/workspaces/:w/html/render` (`{ document, data, fileName }`, streamed, one
  credit per page once per Idempotency-Key, `generate` key scope) and `POST .../html/validate`
  (free dry run, with `layout` the page count). Routes stay under the workspace like every other
  route, not `/v1/html/...` as the backend sketch had them; an API key already names its workspace.
- **Jobs:** a bulk job over an HTML template builds each record's template in turn
  (`renderBulk`'s `recordInput`), so the pool sends a template with every record.

## Consequences

- Raw HTML bulk jobs are not offered: save the HTML as a template and run a job over it.
- Request bodies arrive as objects without a prototype; the data is copied into plain objects
  before `@pageloom/print` checks it.
