# 0079. References

- Status: accepted
- Date: 2026-12-10

## Context

Item 2.6c. The `ref` run (`target`, `show`: `number`, `title` or `page`) was refused. A page number needs the
pages, which are broken after the text is set (contracts.md: page numbers in body text were not covered).

## Decision

- **`number`** is the label and count of the target's numbered caption (`Figure 2`), from the captions pass
  (adr/0078). **`title`** is a heading's text, or the text of a captioned block's caption, without its label;
  fields in either are read. A target with no caption number, or one that is neither a heading nor a captioned
  block, is `render.unsupported` at the reference's path. A target the body does not show is refused too.
- **`page`** is the number, in the document and in decimal, of the page where the target first stands. The engine
  breaks the pages, finds where each block stands, and lays the document out again with those numbers; it
  repeats until every reference shows the page its target stands on, at most four times more, and otherwise
  stops with an error. The first pass shows as many zeros as the document has digits. Documents with no
  `page` reference are laid out once. This goes round the loop that re-breaks for taller headers (adr/0066).
- **Links:** a reference is a link to its target; for a copy a repeat made it leads to the copy in the same item,
  as other links do.
- **Not built:** the page in the section's number style (`roman`, letters), as page numbers in headers; `show`
  of a list item's number.

## Consequences

- A document with `page` references costs two or more layouts.
- The first pass can break lines differently from the last, so a reference that grows a line may move its own
  target; the loop settles it, or says it cannot.
- Contents (2.6e) uses the same loop.
