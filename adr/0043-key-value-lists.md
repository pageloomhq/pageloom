# 0043. Key-value lists, and addresses deferred

- Status: accepted
- Date: 2026-12-05

## Context

The model names `keyValue`'s properties but not what they do. `address` needs "a country data pack"
(`model.md`), and no pack, field names or country orders are defined.

## Decision

- Bound data is a list of `{ label, value }` objects, so their order and wording are the sender's.
- `columns`: labels in `labelWidth`; without it as wide as the longest label if everything then fits unwrapped,
  otherwise up to half the width, less if the values' longest word needs it. Values stand 8 pt beside them, tops
  aligned; mirrored for right-to-left, which `auto` decides by the labels. `inline`: label, space, value.
- The list's `spaceBefore`, `spaceAfter` and `indent` stand around the whole of it.
- Every list a block reads counts against the 100,000 items of a document (adr/0038), once for each block and
  copy of it. That limits table rows too, which had no limit.
- An empty value keeps its label. A list divides between items only.
- `address` moves to item 2.9, with the country packs. Until then an address is written as fields in the order
  the template wants.

## Consequences

- Punctuation after a label is part of the label.
- No spacing between items besides their line height.
- Dividing copies the rest of a list: the item limit bounds the time, and better waits for items 2.4 and 2.7.
