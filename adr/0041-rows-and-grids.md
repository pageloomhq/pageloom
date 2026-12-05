# 0041. Rows and grids without Taffy

- Status: accepted
- Date: 2026-12-05

## Context

`engine.md` and adr/0010 give rows and grids to Taffy. What the model asks of them is a width for each column and
rows as high as their highest cell. Taffy measures each text several times, and here a measurement is a whole
block; using it needs its WebAssembly passed with the render options and a new service for plugins.

## Decision

- The `row` and `grid` plugins work out column widths themselves and lay each child out once, measuring only for
  `auto` columns. No change to the render options or the plugin contract. This replaces Taffy for rows and grids
  in adr/0010.
- Percentages are of the width left by the gaps, so two columns of 50% fit with a gap between them.
- `auto` shrinks from its content's widest towards its narrowest; `fill` shares the rest equally. A column
  with nothing that would take room may have no width.
- A row, grid or table reports its size from its widths and what its columns hold. Headers and footers are
  measured with placeholder page numbers on every page, so that widths do not move.
- A grid has at most 100 columns.
- A row is never divided. A grid divides between rows.
- Taffy remains for CSS flex and grid in the HTML renderer.

## Consequences

- No flexbox behaviour: no wrapping, growing by weight or baseline alignment.
- Columns that cannot fit are an error rather than overflowing.

## Alternatives considered

- **Taffy:** repeated measurement, a depth limit, a WebAssembly that bad input can break, and an API change.
