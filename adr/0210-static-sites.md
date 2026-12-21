# 0210. Docs and marketing sites as static files from our own Markdown renderer

- Status: accepted
- Date: 2026-12-21

## Context

Phase 6 (build-plan.md) asks for docs and tutorials, a template gallery, pricing, a trust centre and a
marketing site. Nothing is hosted yet (hosting and domains come later), so the sites must build to
plain files that any static host serves, and must not add dependencies. `apps/docs` was an empty
package reserved for the developer docs (architecture.md). ADR numbers 0193-0209 are left to the
Phase 5 thread that is running at the same time.

## Decision

- Sites are static HTML built by a Bun script (`bun run --cwd apps/docs build` → `apps/docs/dist`).
  No framework, no client-side rendering; one small search script (title and heading index in
  `search.json`). Every link is written relative, so the site works under any base path (GitHub
  Pages project path, a sub-folder of a self-hosted install or its own domain).
- Our own Markdown renderer (`apps/docs/src/markdown.ts`): the subset our pages use (ATX headings
  with stable ids, paragraphs, fenced code, pipe tables, nested lists, quotes, rules, code spans,
  links, bold, italic). Raw HTML is escaped, never passed through; links other than https, mailto,
  `#`, site paths and plain relative paths become `#`.
- Pages reuse the repository's Markdown where it exists (`docs/api/README.md`,
  `docs/self-hosting.md`, `packages/print/README.md`), so there is one copy of each guide. Links
  between repo files are mapped to site pages; other repo links go to GitHub.
- The API reference is generated from `docs/api/openapi.json` (one page per tag, staff-only
  `Auth: Admin` left out); error codes from core's `ERROR_CODES`. Tests fail on any broken internal
  link or anchor and on any public operation missing from the reference.

## Consequences

- No new dependencies; the docs stay in step with the API because they are built from the same
  files the API tests check.
- No syntax colouring in code blocks (could reuse the code block plugin's scanner later).
- Publishing the site is a separate, approved step (not part of this ADR).
