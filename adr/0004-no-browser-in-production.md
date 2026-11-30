# 0004. No browser in production: native HTML renderer

- Status: accepted
- Date: 2026-11-30

## Context

Customers want PDFs from HTML. A headless browser takes hundreds of MB and seconds per page, widens the
attack surface, cannot ship inside partner or offline installs without being installed there, and renders
differently from our engine.

## Decision

No browser engine runs in production. `packages/html` parses HTML and CSS (parse5, css-tree), cascades the
supported properties and converts to v2 blocks and runs, which go through the same layout, pagination and
drawing as every template (`docs/design/html.md`).

- A documented subset of HTML and CSS; no JavaScript; every response lists skipped features.
- Chromium is used only in CI, as a reference to compare output against.
- "In production" is about server-side rendering: the engine also runs in the user's browser for the editor
  preview.
- A Chromium compatibility engine may be added later on customer demand, as a separate isolated service. It
  needs a new ADR.
- Whether to run a temporary interim engine (WeasyPrint) is not decided here; spike N0 decides it.

## Consequences

- HTML pages are cheap to serve, run offline, and match the editor preview.
- We must build and maintain the cascade and layout for the supported subset.
- Customer HTML that needs JavaScript or unsupported CSS will not render fully.

## Alternatives considered

- **Headless Chromium:** widest compatibility, but heavy, slower, harder to secure and not identical to the
  editor.
- **WeasyPrint as the HTML renderer:** a second engine with its own text and layout results.
- **litehtml or Blitz:** another layout and text stack beside ours; N0 compares them for coverage and effort,
  and adopting one would need a new ADR.
