# 0064. Anchors to the foot of a page, and rolls

- Status: accepted
- Date: 2026-12-07

## Context

Item 2.2d: `anchor: 'bottomOfPage' | 'bottomOfLastPage'` and `continuous` pages (`pagination.md`, "Anchored content",
"Page formats"). The paginator refused all three, and Receipt58 and Receipt80 could not render. Pages of different widths
within a section (first-page margins that narrow the page) are not in this item: a section is still laid out at one width.

## Decision

- **`bottomOfPage`:** the box stands on the last lines of the page it falls on, and the content that follows flows above
  it: the room of the page shrinks by its height. If the room left is too small it goes to a new page first; one taller than
  a page is `render.block_too_tall`. It does not end the page.
- **`bottomOfLastPage`:** the box waits until all other content is placed, then stands at the foot of the last page. Several
  stand together in the order they were written. If they do not fit the room left they start a new page. A section of
  nothing else has one page with them at its foot.
- **Roll:** `page.continuous: true`, or a `Receipt58` or `Receipt80` size (58 and 80 mm wide). A roll has no orientation
  (landscape is refused). Its page is as long as the top margin, its content and the bottom margin or footer, up to 14,400
  pt, and a longer roll continues on another page of at most that length. Forced breaks start a new page, as anywhere.
  `SectionSetup.size.height` of a roll is that largest height; each `Page.size` is the length it got.
- **On a roll** anchors mean nothing and are placed in the flow, and keep rules apply as on any page.
- **Footers** are placed from the foot of their own page's size, not the section's.

## Consequences

- No profile switch: the options were refused before, so no document of profile 1 can have used them.
- A box anchored to the foot of a page is a block of the flow: the order of the page's content, and so of tags, follows the
  order written, except that `bottomOfLastPage` boxes come last.
- Widths: first-page margins that change the width wait for item 2.2d-ii, which needs layout at more than one width.
