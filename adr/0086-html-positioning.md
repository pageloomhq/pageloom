# 0086. HTML inline-block and positioning

- Status: accepted
- Date: 2026-12-15

## Context

Item N2 (layout), last slice: `display: inline-block` and `position`. The converter turns HTML into template
blocks before layout, so it knows no box's place on the page. Model v2 has rows with content-sized (`auto`)
columns, and section underlays and overlays whose items stand in frames measured from the page's top-left corner
on the pages they name. The `canvas` block is not built in the engine.

## Decision

- **Inline-block boxes** with only white space between them become a row: each box as wide as its content or its
  `width`, packed by the parent's `text-align` with empty growing stacks, and the collapsed white space between
  them as a gap of one space of Noto Sans (0.26 em). The row aligns tops; another `vertical-align` is reported.
  An inline-block box inside a line of text stays in the text and is reported.
- **Widths** in rows (flex items too) and positioned boxes count padding and borders unless `box-sizing:
  border-box`, as CSS does; the default sheet gives tables `border-box`, like browsers.
- **Absolute and fixed boxes** with no positioned ancestor below the body stand on the page area, the containing
  block of paged media: `absolute` on the first page, `fixed` on every page. `z-index` below 0 puts the box in
  the underlay, otherwise the overlay, in `z-index` order. The frame comes from `top`, `right`, `bottom`, `left`,
  `width`, `height` and the margins; a box without a width hugs the side it is set against (a row with an `auto`
  column). An empty box with a set size, such as a page frame, is a rectangle with the box's fill and border.
- **Kept in the flow and reported:** absolute boxes inside a positioned box, boxes with neither `top` nor `bottom`
  with a `height` (their place depends on layout), and `relative` offsets. `sticky` is static.
- The body's padding adds to the page margins, like its margin.

## Consequences

- New corpus page `certificate.html` (A4 landscape): a page frame underneath, a number box at the top right, a
  footer line on every page, a row of badges and a row of signature lines.
- Not yet: boxes inside a positioned box (needs the `canvas` block or layout feedback), running headers and
  footers from `position: fixed` (N3, print CSS), baseline alignment of inline-block boxes, `border-radius`.
