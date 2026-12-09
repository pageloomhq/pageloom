# 0074. Carried totals, continuation rows and a footer on every page

- Status: accepted
- Date: 2026-12-09

## Context

Item 2.4d: running subtotals carried forward and brought forward (`carryForward`), "continued" notes
(`continuationRows`) and a footer row on every page (`footer: 'everyPage'`). The model gives `carryForward` only as a
string and `continuationRows` as runs above and below. Rows added at a break stand under the last row of the part
above, so the paginator must leave room for them; a total must be exact, and plugins could read data only as text.

## Decision

- **`carryForward`** is the `path` of a bound column. At each break the part above ends with a row of the total of
  every row above the break, and the next part begins, under its repeated header, with the same total. The values
  are summed exactly (core's `Decimal`, as `sum()`), nothing adding nothing and anything but a number an error, and
  shown in the column's format. The label spans the columns before the total's (after it, if it is the first);
  `continuationRows.bottom` and `.top` replace the default labels "Carried forward" and "Brought forward".
- **`continuationRows`** without `carryForward` are notes across the table, under the part above a break and over
  the part below.
- **`footer: 'everyPage'`** closes every part with the footer row, under the carried row, as well as the table.
- A row divided between pages (adr/0073) counts in its last part. Rows added at breaks are not counted as rows for
  the minimum rows. Static tables refuse all three.
- **Contract:** `LayoutBox.breakFoot` is the height of the rows a box adds under a break; the paginator chooses
  only breaks with that room below them. `ValueReader.number(path)` reads a number exactly. The engine exports
  `formatValue`, so that a plugin formats a value as a field would.
- The rows a break adds are set with the longest total they may show, for the room they take; a row divides only if
  no page holds it with the header and those rows.

## Consequences

- Tables without these settings have no `breakFoot` and lay out as before; existing goldens are unchanged.
- The default labels are English; a template in another language sets `continuationRows`.
- A total wider than its column wraps, and the room kept for it is that of the longest total.
