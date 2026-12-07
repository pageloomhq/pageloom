# 0061. Splitting paragraphs between lines, and the first profile switch

- Status: accepted
- Date: 2026-12-07

## Context

Item 2.2a lets a paragraph or heading divide between pages (`pagination.md`, "Other blocks": paragraph at page end,
orphans and widows). Until now a text block was one unbreakable box: one that did not fit moved whole. Splitting
changes where pages break in every existing document that has a paragraph at a page end, so by ADR 0056 it needs a
profile.

## Decision

- **Switch:** `splitParagraphs`. Profile `1` has none (as before); profile `2` turns it on. With no profile named, the
  latest is used, so new renders split and a stored `profile: '1'` re-renders as before.
- **Breaks:** with the switch on, a text block's `breaks` are the bottoms of its lines, except the last
  (`between-lines`, cost 1). It also asks for `orphans: 2` and `widows: 2` in `keep`, which the block's own flow
  options override.
- **Orphans and widows are the paginator's:** like minimum rows, they are checked where a break is chosen: a break is
  allowed only if at least `orphans` lines stay above it and `widows` go below. When no allowed break fits, the block
  moves whole and the trace says `orphans` or `widows`. When no page could hold it, it is divided anyway at the best
  break, as for rows. Neither is refused by `checkKeep` any more.
- **Dividing:** `fragment` for paragraphs and headings gives the first part the lines above the break and the second
  the rest, moved up to its top. The first part drops the space after the paragraph, the second the space before.
  Both keep the box's ID and the lines' offsets into the one text, so positions for hit testing (adr/0057) are the
  same wherever the text falls. The two parts are tagged as separate elements, one on each page.
- **Not changed:** no contract field. `BreakKind`, `BreakReason` and `KeepRules` already had what is needed.

## Consequences

- Documents of profile `1` keep their pages; the 2.2a golden cases are made with profile `2`, and older cases that
  have a paragraph across a page end are pinned to profile `1` or re-approved after review.
- A paragraph split across pages is two structure elements, not one; joining them is a later item for the structure
  tree (ADR 0049 to 0051).
- The render report does not yet say when orphans or widows could not be kept (2.2e).
