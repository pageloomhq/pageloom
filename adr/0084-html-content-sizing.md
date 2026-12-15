# 0084. HTML tables and flex items sized by content

- Status: accepted
- Date: 2026-12-15

## Context

Item N2 (layout), first slice. N0 gave every unsized table column and flex item an equal share (`fill`), where a
browser sizes them by content. The engine already has `auto` widths: content width, shrinking towards the
narrowest as room runs short (ADR 0041).

## Decision

- **Flex items** without a width are `auto`; `flex-grow` above 0 (or `flex: 1`, `flex: auto`) makes them `fill`.
  Grow factors other than 0 and 1 are reported, since fill columns share equally.
- **Packing** (`justify-content`) when nothing grows: `space-between` puts an empty `fill` stack between items,
  `flex-end` one before them, `center` one on each side; `space-around` and `space-evenly` pack as `center` and are
  reported. A spacer adds one `gap` of its own.
- **Table columns** without a width are `auto`, so a table with no width shrinks to its content, as in a browser.
  A table with a width of its own stretches: the unsized column with the most characters of text becomes `fill`
  and takes the room left. Browsers share that room out in proportion to content width; our columns cannot.

## Consequences

- The invoice and report goldens change: content-sized address boxes and summary tiles, a narrower report table.
- Still to come in N2: images, `inline-block`, positioning. Hairlines can show between filled header cells.
