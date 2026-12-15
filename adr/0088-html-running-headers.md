# 0088. HTML running headers and footers

- Status: accepted
- Date: 2026-12-15

## Context

Item N3 (pagination and print CSS), second slice. Print CSS sets headers and footers in `@page` margin boxes,
with `counter(page)`, `counter(pages)` and running elements (`position: running(x)`, `content: element(x)`).
The engine has section headers and footers with `default` and `first` variants, page number and page count runs,
and places a header `headerDistance` below the page's top edge, keeping the body below it.

## Decision

- `@top-left`, `@top-center`, `@top-right` make the header and the `@bottom-*` boxes the footer. One box is a
  full-width block aligned as the box is (left start, center centred, right end); several make a row of three
  equal columns with empty stacks for missing boxes. The other ten margin boxes are reported.
- `content` takes strings, `counter(page)` and `counter(pages)` with a counter style (decimal, roman, alpha), and
  `element(name)` on its own; anything else is reported. A box's own font, colour and alignment apply over the
  root element's style.
- A running element leaves the flow (the first of each name) and is copied, with new IDs, into the boxes that
  name it.
- `@page :first` boxes add to the others on the first page and become the `first` variant; `content: none` there
  removes a box, and no box at all gives `first: null`.
- The header and footer stand in the middle of the page margin, as CSS centres a margin box: the distance is half
  of what the margin leaves after one line of the box's text (the converter cannot measure taller content).

## Consequences

- New corpus page `handbook.html`: two pages, a running masthead and title on later pages, "Page N of M" below.
- Not yet: Puppeteer-style header and footer HTML (`pageNumber` classes, PR.3), `:left`/`:right` variants,
  named pages, `string-set`, counters in `::before`/`::after`.
