# 0092. Header and footer HTML in the print package

- Status: accepted
- Date: 2026-12-15

## Context

PR.3: `header` and `footer` options take HTML, CSS, a height and a distance, with Puppeteer's field classes
and `{{}}` placeholders (spec, section 4). The engine already sets headers and footers at their distance and
pushes the body down when they need more room (adr/0062).

## Decision

- **Scoped CSS:** each header and footer is converted by `@pageloom/html` on its own, with a default sheet
  (no margins, 9 pt) and then its own CSS, so body CSS never reaches it and its CSS never reaches the body.
  Its IDs, style names and links to IDs get a `header-` or `footer-` prefix so they cannot meet the body's.
- **Fields:** `HtmlOptions.fields` lets the converter replace an element with a known class
  (`pageNumber`, `totalPages`, `title`, `date`, `url`, `section`) and `{{name}}` in text. Page numbers become
  `pageNumber` and `pageCount` runs in `pageNumbers.format`; `section` the level 1 running title; title, URL,
  date (`{{date:YYYY-MM-DD}}`, from `output.createdAt`, never the clock) and `variables` are text runs, so a
  value is never read as HTML. A name with no value is shown empty with a `print.missing_value` warning.
- **Room:** `distance` sets the template's header or footer distance (engine default 36 pt otherwise). An
  automatic height lets the engine push the body; a fixed height raises the page margin to distance + height.
  Content taller than its room gives `print.header_too_tall` / `print.footer_too_tall`. Fixed heights do not
  clip yet.
- **Precedence:** an option's header or footer replaces the one from `@page` margin boxes; `null` removes it.
- `printTemplate(options)` is exported so golden cases lay out exactly what `print` assembles.

## Consequences

- Variants (first, even, last pages) follow in PR.4 on the same `HeaderFooterSet`.
- Fixed in passing: an inline flex item is a block of its own in CSS, so it now keeps its own text-align.
- New golden `print-minutes` (A5, header with title and a variable, footer with page x of y).
