# 0178. Charts as a block plugin drawn by the engine

- Status: accepted
- Date: 2026-12-20

## Context

Build item 5.8 starts with charts. The model has had `{ t: 'chart', kind: 'bar' | 'line' | 'pie',
binding, props }` since Phase 1 with no plugin. Charting libraries draw to SVG or canvas in a browser
and measure text their own way; the engine's rule is one engine, one truth, with every text set by
the text engine and every shape in the display list.

## Decision

- A `chart` plugin in `packages/plugins/src/chart`, no dependency. `props` holds its settings
  (`label`, `values`, `names`, `height`, `colors`, `title`, `alt`, `legend`, `min`, `max`), checked
  by `validate` (unknown settings are refused, as elsewhere). The core schema is unchanged.
- Layout works out every bar, line, slice, grid line and label (labels through `ctx.text`, in the
  template's fonts, requested as resources); `draw` emits paths and glyph runs. Axes use round steps
  (1, 2, 2.5, 5 × 10ⁿ). Category labels that do not fit are shown every n-th.
- A chart is one atomic box of fixed height; it never splits. It is a `Figure` with `alt` (else its
  kind and title), so PDF/UA files stay valid (checked with veraPDF).
- Up to 1,000 items and 8 series; a pie refuses negative values (`render.chart`).
- The studio adds charts from the Add panel with a Properties section (kind, list, fields, title,
  description).

## Consequences

- Charts are deterministic and identical on the server, in the studio and in print.
- Not yet: stacked or horizontal bars, area and scatter charts, value labels on bars, number formats
  on the axis, a data table alternative for screen readers.
