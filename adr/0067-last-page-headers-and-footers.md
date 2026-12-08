# 0067. Headers and footers of the last page, and variants that show nothing

- Status: accepted
- Date: 2026-12-07

## Context

Item 2.3 asks for a different footer on the last page (totals, signature, terms) and for hiding a header or footer on
a chosen kind of page. The model already had `last` in `HeaderFooterSet`, which the engine refused, and only `first`
could be `null`.

Which page is last is known only after the pages are broken, but the room on a page depends on its header and footer.
A last footer taller than the default one may not leave room for what was placed on that page.

## Decision

- **Which variant a page shows:** on the last page of a section, `last`; then `first` on its first page; then `even` on
  even pages of the document; then `default`. So a section of one page shows `last` when it has one. `first`, `even` and
  `last` may be `null`: nothing is shown, and the page has the room of its margins. A missing variant falls through to
  the next rule.
- **Breaking with a last variant:** the pages are broken as before. If everything on the final page stands within the
  room that the last page's header and footer leave, nothing changes. If not, the paginator breaks the section again:
  1. with the final page given the room of a last page. If everything still ends on that page, it is the last page;
  2. otherwise with every page from it on given only the room that both its own header and footer and the last page's
     leave. What does not fit moves to a new page, and whichever page turns out last fits its header and footer;
  3. if even that room is too small for a box (`render.block_too_tall`), the pages stand as first broken and a page is
     added that has nothing but the last header and footer. The trace records it with the new `BreakReason`
     `last-page`.
  Pages before the final page are the same in every attempt, and only the decisions of the attempt kept are recorded.
- `PageVariants.even` and `.last` may be `null`; `variantFor` and `contentArea` take a `last` flag. `BreakReason` gains
  `last-page`. The room plugins are told about (`pageRoom`) is the least of every kind of page, the last included.

## Consequences

- A section with no `last` variant is broken once, as before: no output changes.
- A section whose last footer does not fit is broken up to three times. Each attempt is a whole section's pagination,
  which is cheap next to layout.
- ADR 0063 said the only blank page is one a break to an odd or even page asks for. A `last-page` page is a second kind:
  it is not blank, since it shows the last header and footer, but it holds no content.
- In step 2, the pages between the old final page and the new last one have less room than they could: the content
  never overlaps a header or footer, at the cost of some space.
- Boxes anchored to the foot of a page stand at the foot of its room; on a last page whose footer is shorter than the
  default one, that may leave a gap below them.
