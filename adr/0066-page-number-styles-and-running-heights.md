# 0066. Page number styles, first numbers, and headers that grow with their numbers

- Status: accepted
- Date: 2026-12-07

## Context

Item 2.3 asks for page numbers in the styles 1, i, I, a and A and for a start number that can be set. The engine
refused every style but `1`, and the model had no start number.

A header or footer is measured with the placeholder number 999 before the pages are broken, and laid out again for
each page once they are counted. Until now a box of another height failed with `render.running_height`. With styles
and start numbers, a real number can be wider than the placeholder ("mmmdccclxxxviii", or "100000"), so a header that
fitted one line can take two.

## Decision

- **Styles** follow the CSS counter styles. Roman numerals (`i`, `I`) are written from 1 to 3999. Letters (`a`, `A`)
  count in base 26 with no zero: a to z, then aa, ab and so on. A number outside a style's range is written in digits.
  The style applies to `pageNumber` and `pageCount` alike.
- **`Section.firstNumber`** (an integer from 1 to 1,000,000, default 1) is the number of the section's first page in
  `section` and `record` numbering. Document numbering always starts at 1, and counts are always the number of pages.
  `SectionSetup` gains `firstNumber`.
- **`page.numbering.label` stays in digits.** Nothing reads it yet (the PDF has no page labels). It will follow the
  style when page labels are written.
- **Headers and footers may differ in height from page to page.** One shorter than its measured height stands where it
  would anyway: a header at the header distance, a footer ending at the footer distance. If one is taller, the pages are
  broken again, with that box measured at the tallest height found. This repeats at most three times; then the render
  fails with `render.running_height`. A taller box makes the body area smaller and so may change page counts, which is
  why the loop has a limit.

## Consequences

- Existing output does not change: digits from 1 to 999 are never wider than the placeholder, so no current template
  makes a second pass. All golden cases are byte-identical.
- A document whose footer grows is laid out more than once, at the cost of the whole body's layout each time. This is
  rare: it needs numbers wider than 999 in its style.
- A footer that grows only on its last pages makes every page keep the taller room. The body never overlaps a header or
  footer.
- Running titles (item 2.3e) also vary in width from page to page, and use the same loop.
