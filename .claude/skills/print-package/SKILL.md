---
name: print-package
description: Building @pageloom/print and its add-ons: HTML to PDF with header/footer HTML, margins, images, MathML/LaTeX, fonts, templates, PDF/A, security, CLI, server. Use for PR.* items.
---

# @pageloom/print

Spec: `docs/specs/print-package.md`. Track and order: `docs/design/print-first-track.md`.

## Rules

- **No layout code here.** `print` only validates options, assembles a template (page setup, sections,
  header/footer variants, placeholder runs) and calls the engine. Pagination, text and PDF writing stay in
  `engine`, `pdf` and `html`. If something is missing there, fix it there.
- **Print CSS maps onto existing engine features** (sections, variants, page number runs, running titles,
  cross-references, tab leaders); never a separate pagination path.
- **Header and footer CSS is scoped** both ways; placeholder and variable values are inserted as text.
- **Portable library:** no React, DOM, `node:*`, `bun:*` in `src/` except `src/cli.ts`.
- **No network or file access:** remote images only via the caller's `fetch`; `file:` refused; no JavaScript.
- **Deterministic:** creation date from options, never the clock; same input → same bytes.
- **No Pageloom concepts in the public API** (templates, workspaces, keys, credits).
- **Add-ons stay optional:** image decoders and Noto fonts live in `print-images` and `print-fonts-noto`; the
  core works without them and warns when a format or script needs one.
- **Entries:** `src/server` and `src/cli.ts` may use `node:*`/`bun:*`; everything else is portable.
- **Data templates** use Pageloom's safe evaluator; values escaped; no JavaScript.
- **Errors** use stable codes from the error catalog; non-fatal issues become `warnings`.

## Tests expected

Option tests; golden PDFs for every header/footer variant at 1, 2, 3 and 50 pages in three scripts;
Paged.js and Puppeteer compatibility corpora (browser reference in CI only); determinism; security inputs;
benchmarks. Before release, tests run against the bundled package in a clean project (Bun, Node, worker).
