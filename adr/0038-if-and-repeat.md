# 0038. Resolving `if` and `repeat`

- Status: proposed
- Date: 2026-12-04

## Context

`if` and `repeat` hold other blocks. The paginator and the plugins work on ordinary blocks, and look them up by
ID.

## Decision

- The engine expands containers into ordinary blocks before anything is checked, measured or loaded. Plugins and
  the paginator never see them.
- An `if` shows its children where its condition holds, otherwise its `else`. Nothing does not hold; any other
  value than true, false or nothing is an error. Conditions are decided once, also in headers and footers.
- A block type that no plugin makes is an error wherever it stands, shown or not. Data is read only for what is
  shown.
- A container may carry a name and `meta`. A style, flow option or other setting on it is `render.unsupported`,
  rather than lost.

## Consequences

- A link to a block that is not shown is `render.link`, which the linter cannot foresee.
- A hidden block's own problems, such as a missing binding, appear only for data that shows it.
