# 0113. The print playground

- Status: accepted
- Date: 2026-12-16

## Context

PR.10e: the spec (section 13) asks for an online playground: paste HTML, header and footer and see the
PDF instantly, running locally in the browser. It closes 0.2.

## Decision

- `apps/playground`: a static site with no server code. Five editors (body HTML, header, footer, data JSON,
  options JSON) saved in `localStorage`; the pages redraw 250 ms after typing stops; warnings are listed;
  "Download PDF" prints the same options. Starts with an invoice that uses data, a header and page numbers.
- A module Web Worker holds one printer (`createPrinter` with `harfbuzz-subset.wasm` and the Noto fallbacks
  fetched from `fonts/` when first needed) and answers `layout` and `print` requests. It posts a "started"
  message once its modules (which wait for HarfBuzz) have run; the page sends nothing before, since a
  message sent earlier is lost.
- The page shows layouts with `<pageloom-preview>` (ADR 0112): no layout code in the app.
- `scripts/build-playground.ts` writes `dist/playground` (bundles, both HarfBuzz files, the Noto fonts and
  their licences); `bun run playground` builds and serves it on 127.0.0.1 for local use.
- `check:playground` (CI) opens the built site in Chromium, waits for the sample to draw and checks that the
  PDF made in the browser is byte-identical to Bun's for the same options.

## Consequences

- The site is about 11 MB with all Noto fonts, fetched only as scripts need them.
- Hosting it publicly waits for the user's go, like the npm and Docker releases.
