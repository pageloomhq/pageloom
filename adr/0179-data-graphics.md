# 0179. Data graphics are chart kinds

- Status: accepted
- Date: 2026-12-20

## Context

5.8 lists data graphics: progress bars, sparklines, ratings and KPI figures (docs/design/model.md).
They are small, read data and are drawn like charts (shapes plus labels in the template's fonts).
A new block type per graphic would add four model types, four plugins and four Add panel entries.

## Decision

- They are more kinds of the `chart` block: `progress`, `sparkline`, `rating`, `kpi` (an additive
  model change; old templates are unchanged). One plugin, sharing the chart's shapes and labels
  (`chart/parts.ts`, `chart/graphics.ts`).
- `binding` is one number for `progress` (`min` 0, `max` 100, `showValue`), `rating` (`max` stars,
  5; rounded to halves) and `kpi` (shown as the data's text; `title` above; `compare` names another
  number and the change is shown as a signed percentage with a green or red triangle drawn as a
  path, not a glyph). A `sparkline` reads a list of numbers, or of items with `values[0]`; a null
  leaves a gap.
- Default heights: progress 12, sparkline 24, rating 14, KPI 56 points; the height range is now 6 to
  2,000 for every kind. A rating is as wide as its stars; the others take the width they are given.
- Each is a `Figure` with `alt` (else its kind and title).

## Consequences

- The studio's chart section offers the four kinds and swaps "List in the data" for "Number in the
  data".
- Not yet: a KPI where down is good (costs), bullet charts, win/loss sparklines, number formats.
