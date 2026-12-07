# 0063. Forced and conditional breaks, requests, and the pages that may be blank

- Status: accepted
- Date: 2026-12-07

## Context

Item 2.2c: `breakBefore` and `breakAfter` to an odd or even page, conditional breaks (`breakBeforeIfLessThan`, the
`pageBreak` block with `ifLessThan`), and the rule that nothing makes a blank page (`pagination.md`, "Fitting and
safety"). Until now only `breakBefore: 'page'` and `breakAfter: 'page'` were supported, and a `pageBreak` block had no
plugin.

## Decision

- **Kinds:** `page`, `oddPage` and `evenPage`. `column` stays refused until flowing columns (2.5). Odd and even refer to
  the page's number in the document (the sheet), so a section that starts on an even sheet is counted from there.
- **The one blank page:** a break to an odd or even page leaves one page blank if the next page is the wrong one. That is
  the only blank page the engine makes. It is a real page: headers, footers, underlays and numbering are drawn on it,
  and the trace records it with the new `BreakReason` `blank-page`. At the top of a page the rule is the same, so a
  first block asking for an even page has a blank first page.
- **Conditional:** `breakBeforeIfLessThan: n` moves a box to the next page if less than `n` points are left. `'content'`
  asks for the box's own height, up to a page. At the top of a page it does nothing.
- **Requests:** a box with no height, no children and no lines, and a break rule (a `pageBreak` block), is a request. It
  is not placed. Its rule goes to the next box that is, so a break at the end of a section, or two together, make no
  empty page. When odd, even and plain breaks meet, the odd or even one wins. A request is not on any page, so it
  cannot be the target of a link.
- **After:** `breakAfter` is the same request, made after the box; nothing follows it at the end of a section.
- **Empty sections:** a section with no body, no header, footer, underlay, overlay or background makes no page, unless
  the document would have none: a document is always at least one page.
- **Plugin:** `pageBreak` (version 1) is a built-in block plugin of its own folder, with no height, no drawing, tagged
  as an artifact.

## Consequences

- `BreakReason` gains `blank-page`; nothing else in the contracts changed.
- Documents of profile 1 with `pageBreak` blocks did not render before (no plugin), and an empty section used to make a
  blank page. The second is a change for profile 1 too: it is a fix to something the design calls a defect, and no
  published document is known to depend on it. Tell me if that is wrong, and it moves behind a switch.
- Widow and keep rules do not look across a request.

Amended by ADR 0067: a section's last page may hold nothing but its last header and footer (`last-page`) when no room beside them holds the content.
