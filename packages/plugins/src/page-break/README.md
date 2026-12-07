# pageBreak

Starts a new page, or starts one only if too little room is left (`ifLessThan`, in points), so that a signature or a
total never begins at the foot of a page.

- **Props:** `ifLessThan?: number`. Without it the next block starts on a new page. With it, the next block moves to
  a new page only if less than that much room is left on the current one.
- **Layout:** no height, nothing drawn, read out as an artifact. It is not placed on a page: its request goes to the
  next block that is, so a break at the end of a section, or two in a row, make no empty page.
- **Page breaks:** it is the break. Decisions are in the pagination trace (`break-before`, `break-if-less-than`).
- **Other ways:** any block may set `breakBefore`, `breakAfter` (`page`, `oddPage`, `evenPage`) or
  `breakBeforeIfLessThan` itself.
- **Not here:** it cannot be a link target, since it is not on a page.
