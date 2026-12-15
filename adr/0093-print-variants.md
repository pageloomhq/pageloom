# 0093. First, even and last page variants in the print package

- Status: accepted
- Date: 2026-12-15

## Context

PR.4: `firstPage`, `evenPages` and `lastPage` each take a header and a footer, `null` removing it there
(spec, section 4). The template model has `first`, `even` and `last` in `HeaderFooterSet` (adr/0067).

## Decision

- Each variant converts like a header or footer (adr/0092), with its own prefix (`header-first-`, ...), and goes
  into the set's `first`, `even` or `last`; `null` stays `null` and removes it on those pages.
- The options' default header or footer replaces the document's whole `@page` set; a variant alone replaces
  only its pages and keeps the document's margin boxes elsewhere.
- One distance holds for all variants of a header or footer: the first one given. Different distances warn
  (`print.variant_distance`). A fixed height of any variant keeps its room on every page.
- Even means an even page number in the document, as in the engine; which variant wins when a page is both
  first and last, or last and even, is the engine's rule (adr/0067).

## Consequences

- New golden `print-variants` (A6, three pages: no header on the first, footer at left on the even page, a
  closing footer on the last).
