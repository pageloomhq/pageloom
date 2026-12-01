# Paragraph

Text in one style. Properties: `runs` and `paragraph` (`align`, `direction`, `lineHeight`).

- Lines break at spaces. All runs must resolve to the same style. A word wider than the page is an error.
- A paragraph is never split: one that does not fit moves to the next page.
- Not yet: justification, spacing, indents, tab stops, lists and splitting between lines (items 1.2, 1.3, 2.2).
  A template that uses them is rejected.
- Tag: `P`.
