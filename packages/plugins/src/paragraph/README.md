# Paragraph

Text with marks. Properties: `runs` and `paragraph` (`align`, `direction`, `lineHeight`, `spaceBefore`,
`spaceAfter`, `indent`).

- Lines break where Unicode allows. A word wider than the space for it is an error.
- Justification, letter spacing and indents follow adr/0021.
- A paragraph is never split: one that does not fit moves to the next page.
- Not yet: tab stops, lists and splitting between lines (items 1.2, 1.3, 2.2). A template that uses them is
  rejected.
- Tag: `P`.
