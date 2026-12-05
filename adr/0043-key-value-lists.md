# 0043. Key-value lists, and addresses deferred

- Status: accepted
- Date: 2026-12-05

## Context

The model names `keyValue`'s properties but not what they do. `address` needs "a country data pack"
(`model.md`), and no pack, field names or country orders are defined.

## Decision

- Bound data is a list of `{ label, value }` objects, so their order and wording are the sender's.
- `columns`: labels in `labelWidth`, or the longest label up to half the width, and values 8 pt beside them,
  tops aligned; mirrored for right-to-left. `inline`: label, space, value on one line.
- An empty value keeps its label. A list divides between items only.
- `address` moves to item 2.9, with the country packs. Until then an address is written as fields in the order
  the template wants.

## Consequences

- Punctuation after a label is part of the label.
- No spacing between items besides their line height.
