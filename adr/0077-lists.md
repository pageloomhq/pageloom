# 0077. Lists

- Status: accepted
- Date: 2026-12-09

## Context

Item 2.6a. The model holds a list two ways: `paragraph.list` (`kind`, `level`, `format`, `start`, `restart`), the
design's own (`tables-lists.md`), and a `list` block (`ordered`, `items`, `binding`) that only the pdfme converter
makes. No plugin drew either; the paragraph plugin refused `list`. The text engine already has hanging indents and
tab stops.

## Decision

- **Paragraph lists are primary.** One pass over each section's body, after `if`, `repeat` and `component` are
  expanded and in document order (also through containers and table cells), numbers the list paragraphs and
  rewrites each into an ordinary paragraph: a marker run, a tab, and `indent` (start 24 pt a level, hanging 24)
  with a tab stop at the text. The marker is real text, so it is searched and copied; the paragraph plugin only
  stops refusing what the engine has already taken out. Lists in headers, footers and underlays are not numbered
  and stay refused.
- **Counting.** Counters are kept for each level. An item resets every deeper level. Any block that is not a list
  paragraph ends the list, and the next item starts at its `start` (default 1); `restart: true` begins again at
  `start` in the middle of a list; `start` elsewhere is ignored. A level above that was never counted shows 1.
- **Markers.** Numbers: `1.`, `a.`, `i.` by level, repeating every three. `format` for numbers has `%1` to `%6`
  (the counter of that level, in decimal) and `%n:a`, `%n:A`, `%n:i`, `%n:I` (in that style); a token for a deeper
  level is an error. Bullets: `•` `–` `‣` by level, or `format` as given. Check: `[ ]`, or `format`.
- **The `list` block** is expanded with the other containers: each item's first block, a paragraph, takes the
  marker; a `list` block inside an item is one level down; `binding` repeats the first item for each item of the
  data. An item that starts with another block is an error. Six levels at most.
- **Not built:** right-to-left items (the text engine has no tabs in right-to-left text; refused for an explicit
  `direction: rtl`), a marker as its own structure element (`Lbl`, with PR.12), the paragraphs after the first
  of an item lining up with its text.

## Consequences

- Markers are the glyphs the fonts have: the bundled Noto Sans lacks `◦ ▪ ☐`, so the default bullets differ from
  the design's table and a template whose fonts have them sets `format`. Placeholder `[ ]` stands for a check box.
- Tables of contents and references (2.6c, 2.6e) can use the same marker text.
- The 52 earlier goldens are unchanged.
