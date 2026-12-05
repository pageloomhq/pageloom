# 0038. Resolving `if`, `repeat` and components

- Status: proposed
- Date: 2026-12-04

## Context

`if` and `repeat` hold other blocks, and a `component` block stands for a named list of them. The paginator and the plugins work on ordinary blocks, and look them up by
ID.

## Decision

- The engine expands containers into ordinary blocks before anything is checked, measured or loaded. Plugins and
  the paginator never see them.
- An `if` shows its children where its condition holds, otherwise its `else`. Nothing does not hold; any other
  value than true, false or nothing is an error. Conditions are decided once, also in headers and footers.
- A block type that no plugin makes is an error wherever it stands in a section or a component that is used,
  shown or not. Data is read only for what is
  shown.
- A container may carry a name and `meta`. A style, flow option or other setting on it is `render.unsupported`,
  rather than lost.
- A `repeat` sets its children once for each item `where` holds for, in the order of `sortBy`: rising, numbers
  or text, items of one key keeping their order, nothing last. `$index` and `$count` are those of the items shown,
  except in `where`, where they are those of the list as sent.
- Each copy of a block has the ID of the template's with `~` and the item's place, as `row~0~2`.
- A copy reads its item. Paths may start with `$root` or `$parent`, and show `$index`, `$first`, `$last` and
  `$count`. A bare computed name inside a repeat is a linter error.
- A link to a block goes to the copy in the same item, otherwise to the first. A link to an `if` or `repeat`
  goes to the first block it shows, and fails only if it shows none.
- `$parent` and the position values mean the same in paths and in expressions.
- A component's blocks read the data where it is used. Each use copies them with `@` and the ID of the block that
  uses it, as `title~0@header`. Links, limits and the linter's rule for computed names inside a repeat apply to
  them as to what a repeat holds. Components have no parameters.
- `groupBy` is not built. A document has at most 50,000 blocks after expansion (`render.block_limit`), 100,000
  items in all its repeats and the lists its blocks read (`render.item_limit`, adr/0043) and 10 million characters of text in its blocks
  (`render.text_limit`). Every item and every block looked at counts against the step budget, an `if` or `repeat` as ten steps.
- Blocks held inside another block cannot be copied yet: such a block in a repeat is `render.unsupported`.

## Consequences


- A link to a block that is not shown is `render.link`, which the linter cannot foresee.
- A hidden block's own problems, such as a missing binding, appear only for data that shows it.
