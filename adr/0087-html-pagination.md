# 0087. HTML break rules and first-page margins

- Status: accepted
- Date: 2026-12-15

## Context

Item N3 (pagination and print CSS), first slice. The engine already paginates: paragraphs divide between lines
(profile 2, two orphans and widows, headings kept with what follows), tables divide between rows and repeat their
header rows. Its flow options apply only to blocks directly in the body; a rule on a block inside another is an
error.

## Decision

- `break-before` and `break-after`: `page` and `always` break, `right`/`recto` and `left`/`verso` go to the next
  odd or even page (left-to-right documents), `avoid` keeps the block with the next (`keepWithNext`, on the block
  before for `break-before`). `break-inside: avoid` keeps a block together; on a table row it keeps every row of
  the table whole (`allowRowSplit: false`), since the engine has no per-row setting.
- `orphans` and `widows` (inherited, default 2 as in the engine) pass on to paragraphs that are blocks of the body.
  Rules on blocks inside a box move to the outer block when they stand on its first or last edge, else are
  reported, as before.
- `@page :first` margins become `firstPageMargins`, top and bottom only: the engine keeps one width per section.
  Other page selectors and margin boxes are reported (margin boxes come with running headers, N3b).
- `thead` rows repeat on every page. A `tfoot` stands once, at the end, and is reported: the engine repeats only
  a bound table's footer row.

## Consequences

- New corpus page `statement.html`: three A4 pages, a 64-row table, a taller first-page margin and a page break.
- Not yet: running headers and footers, page counters, named pages, `:left` and `:right`.
