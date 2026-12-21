# 0232. Stacked bars and axis formats in charts

- Status: accepted
- Date: 2026-12-21

## Context

Charts (adr/0178) drew grouped bars and showed axis numbers plainly, with at most two decimals.
Reports want part-of-whole bars (stacked), money and percentages on the axis, and dates as labels.

## Decision

- `props.stacked: true` (bar charts only; others are refused): one bar per item, its series on top of
  each other from zero, negative values stacked below zero, with a thin white edge between parts.
  The value axis reaches the largest sum of positives and the smallest sum of negatives.
- `props.axisFormat`: the template formats `number`, `integer`, `percent` or `currency` (with its
  code), checked when the template is validated. Ticks are rounded to nine decimals before they are
  formatted, as the steps are added up. A sample of formatted text is asked for when fonts load, so
  currency signs and separators have a font.
- `props.labelFormat`: any template format for each item's label, read through `ValueReader.text`
  (a date label shown as "Dec 1, 2026").
- Studio: chart properties get "Stack the bars of each item" (bars) and "Numbers on the axis"
  (bars and lines), with a currency code for money.

## Consequences

- Charts without the new props draw exactly as before.
- Formatting goes through `Intl`, as every other template format does.
