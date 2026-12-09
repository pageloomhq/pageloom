# 0075. Table groups and columns from data

- Status: accepted
- Date: 2026-12-09

## Context

Item 2.4e: grouping with subtotals, and columns that come from data (`columnsFrom`). `whenEmpty` was already built.
The model had `columnsFrom` with no limit and no grouping field on tables (`groupBy` exists only on `repeat`, and
the engine does not read it).

## Decision

- **`groups: { by, header?, subtotal?: { label?, columns } }`** on a bound table (model gains an optional field;
  no migration). A group is a run of adjacent items whose `by` values read the same as text: tables have no
  `sortBy`, so unsorted data gives a heading each time a value comes back. The heading is one row across the
  table, shaded as a footer row is; `header` runs are read from the group's first item (text, field, break), and
  without them the heading shows the value. `subtotal.columns` name column `path`s, summed exactly (`Decimal`) and
  shown in each column's format; `label` stands in the first column that is not summed.
- **Breaks:** a heading has no break after it and a subtotal none before it, so they stay with the first and last
  row. A group that goes on over a break shows its heading again over the part below, under the repeated header
  and any brought-forward row. Group rows are not body rows: they do not count in `carryForward` totals and have
  their own IDs (`.g0`, `.s0`). The heading does not take part in the room kept for a tall row to divide.
- **`columnsFrom: { binding, header, cell, insertAfter?, max? }`**: one `auto` column for each item of the list
  at `binding`, after the column whose `path` is `insertAfter`, or at the end. `header` is read from the column's
  item. In `cell`, a field reads the row's item and `$column` in its path is the column's place in the list
  (`sales.$column` is `sales.0`, `sales.1`, ...). More than `max` (default 12) columns is an error; shrinking and
  repeating a key column over several pages are not built.
- The engine leaves `columnsFrom` and `groups` runs to the plugin (as `cell`, adr/0071), since they name items.
- Static tables refuse both. `insertAfter` and the subtotal columns must name a column's `path`.

## Consequences

- Tables without these settings are unchanged; the 50 earlier goldens are byte-identical.
- Row IDs `.g` and `.s` are new; a template that relied on none existing is not affected.
- A group's repeated heading adds its height to the part below, which the paginator sees as any other row.
