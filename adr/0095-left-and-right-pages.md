# 0095. Left and right pages in HTML and print

- Status: accepted
- Date: 2026-12-15

## Context

PR.5b (print CSS v1 gaps): `@page :left` and `@page :right` were reported and dropped, and the print option
`page.mirrorMargins` only warned. The engine already has header and footer variants (`even`) and mirrored
margins (`page.mirrored`).

## Decision

- Pages follow print convention: the first page is a right page, so odd pages are right and even pages left.
- Margin boxes of `@page :right` join the default header or footer; those of `@page :left` make the `even`
  variant. `:first` wins over a side on the first page, a side over plain `@page`. An edge with side rules
  but nothing left to show on even pages gets `even: null`.
- Other declarations of `:left` and `:right` (margins, size) are reported as `@page :left <property>`; the
  engine's pages share one width, and mirroring covers the common case.
- `HtmlOptions.page.mirrored` sets `page.mirrored`; print maps `page.mirrorMargins` to it.

## Consequences

- Still reported: `@page :blank` (the engine adds no blank pages) and named pages (`page: x`), which would
  need one section per page name; both are left for a later slice.
