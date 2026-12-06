# 0050. Tables in the structure tree

- Status: accepted
- Date: 2026-12-06

## Context

A table was one `Table` element with its text as its content: a screen reader could not tell rows or cells, nor
which cells head a column (docs/design/tables-lists.md: header cells are tagged with their scope, automatically).
Rows and cells are boxes that the table plugin makes for no block of their own, which `tags()` cannot tag.

## Decision

- A layout box may carry `tag`, the structure element of a box made for no block of its own: its role and, for a
  header cell, its `scope`. A block's own box is still tagged by its plugin.
- The display list's `beginTag` gains an optional `scope` (`Column` or `Row`), so its binary format is version 2.
  Version 1 files are not read.
- A table is `Table`, then one `TR` for each row, then `TH` (scope `Column`) in the header row and `TD` elsewhere.
  The writer writes the scope as `/A << /O /Table /Scope /Column >>`.
- A `TD` or `TH` is kept in the tree when it holds nothing, as the cells of a row are its columns.
- A header repeated at the top of a later page is an artifact, as it is drawn apart from the rows.

## Consequences

- `THead` and `TBody` are not written: rows follow the table directly, which is valid.
- A header column (scope `Row`) has no way to be asked for yet; the display list can carry it.
- There are no lists to tag until a list block exists.
- A table that continues on the next page is one table on each page.
