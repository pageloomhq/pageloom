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
- A `repeat` sets its children once for each item `where` holds for, in the order of `sortBy`: rising, numbers
  or text, items of one key keeping their order, nothing last. `$index` and `$count` are those of the items shown,
  except in `where`, where they are those of the list as sent.
- Each copy of a block has the ID of the template's with `~` and the item's place, as `row~0~2`.
- A copy reads its item. Paths may start with `$root` or `$parent`, and show `$index`, `$first`, `$last` and
  `$count`. A bare computed name inside a repeat is a linter error.
- A link to a block goes to the copy in the same item, otherwise to the first.
- `groupBy` is not built. A document has at most 50,000 blocks after expansion (`render.block_limit`), and every
  item counts against the step budget.

## Consequences


- A link to a block that is not shown is `render.link`, which the linter cannot foresee.
- A hidden block's own problems, such as a missing binding, appear only for data that shows it.
