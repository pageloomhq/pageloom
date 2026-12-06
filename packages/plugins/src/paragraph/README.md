# Paragraph

Text with marks. Properties: `runs` and `paragraph` (`align`, `direction`, `lineHeight`, `spaceBefore`,
`spaceAfter`, `indent`).

- Lines break where Unicode allows. A word wider than the space for it is an error.
- Justification, letter spacing and indents follow adr/0021.
- A paragraph is never split: one that does not fit moves to the next page.
- A run `{ "r": "image", "source": …, "height": 12 }` sets a picture in the line (adr/0047): `height` in points,
  its width from the picture's shape. It stands on the baseline, is a break on either side and never inside, takes
  its place in right-to-left text without being turned, and makes its own line taller, no other. It is wider than
  a line, or more than 200 to a paragraph, is an error. It has no marks, so an underline or a link stops where it
  stands and goes on after it. It has no alternative text yet, and copying the text gives nothing for it. Headings, table cells and key-value lists take such runs the same way.
- Not yet: tab stops, lists and splitting between lines (items 1.2, 1.3, 2.2). A template that uses them is
  rejected.
- Tag: `P`.
