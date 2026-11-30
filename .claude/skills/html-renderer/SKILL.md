---
name: html-renderer
description: Native HTML to PDF and HTML import: parse5, css-tree, cascade, HTML to blocks, HTML templates. No browser.
---

# Native HTML renderer

Source of truth: `docs/design/html.md`, details in `docs/specs/html-to-pdf-plan.md`.

## Non-negotiable rules

- **No browser in production.** Never add Chromium, Puppeteer, Playwright or another browser to the
  production renderer. Chromium may only be used in CI as a reference to compare output against. A
  Chromium engine is a later, separate decision.
- **No JavaScript execution** from HTML, ever: `<script>`, event handlers and `javascript:` URLs are ignored
  and reported.
- **Portable code:** `packages/html` must not import `node:*`, `bun:*` or React; it runs in workers and in
  the browser. Taffy is used through WebAssembly.
- **One engine, one truth:** text is shaped and measured only by our text engine; tables use the engine's
  table layout; output goes only through the display list.
- **Supported subset only** (plan section "What HTML and CSS version 1 supports"). Every unsupported
  element, property or value is skipped and added to the response's `unsupported` report; nothing is
  silently ignored.
- **Resources:** only images and fonts are loaded, through the images-assets pipeline and its SSRF-safe
  fetcher; no other external requests.
- **Templates:** placeholders are evaluated by our safe expression evaluator; output is escaped by default;
  raw HTML insertion is explicit and sanitized.
- **Limits:** input size, nesting depth, CSS size and page count are capped; hostile input fails fast with a
  clear error and is never billed.
- **HTML import** converts the renderer's own box tree into template JSON; it never needs a browser snapshot.

## Tests expected with every change

HTML corpus golden PDFs, canvas equals PDF, computed-style checks against the reference, hostile-input
tests, and benchmarks. Never approve golden snapshots yourself.
