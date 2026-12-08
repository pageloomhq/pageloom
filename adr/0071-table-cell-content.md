# 0071. Table cell content and row conditions

- Status: accepted
- Date: 2026-12-08

## Context

Item 2.4a asks for a column's `cell` runs in bound rows, `rowStyleWhen`, `auto` and `min` widths and a footer row.
Cell runs and row conditions must be read once per item, with paths relative to that item. The engine resolved every
run of a block against the document's data and refused `cell` content; `ValueReader` gave text and lists, but no
condition and no reader for an item.

## Decision

- **Contract:** `ValueReader` gains `condition(source, path)`, which evaluates an expression the way `when` does,
  and `eachItem(path)`, which gives a reader for each item of a list, in order. Inside an item's reader, paths and
  expressions are read from the item. Reading a list's items counts it once, like `list`.
- **Cell runs** are left to the plugin: the engine passes a column's `cell` untouched, and the table sets each
  item's runs with that item's reader. Text, `field` and `break` runs are allowed; others are `render.unsupported`.
- **Footer row:** `footer: 'lastPage'` (the default) adds a row of the columns' `footer` runs after the last row,
  read from the document's data, when a column has one. `everyPage` waits for 2.4d.
- **Widths:** `auto` and `min` follow the shared column widths (ADR 0041). A column's `min` is applied after the
  widths are shared, so other fill columns keep no room for it.

## Consequences

- Tables without `cell` runs or `rowStyleWhen` read their rows as before, and render the same bytes.
- Other plugins that repeat content per item (lists, repeaters) can use `eachItem` in the same way.
- The contract change adds two methods every `ValueReader` must provide.
