# Footnotes (PR.13a)

Status: accepted and built (adr/0128). Differences from this proposal are listed in the ADR.

## What the user gets

- HTML: `<span class="fn">Text of the note</span>` with `.fn { float: footnote }`. This is the CSS GCPM and
  Paged.js form, so existing print CSS works. `::footnote-call` and `::footnote-marker` style the number in
  the text and in the note. `@page { @footnote { border-top: 0.5pt solid; margin-top: 6pt } }` styles the
  area.
- Templates (model v2): a new run, `{ r: 'footnote'; runs: Run[] }`, inside any paragraph, table cell or
  list item. The editor shows a superscript number and edits the note in a popover. That editor work is
  Phase 4, not this item.

## Numbering

- Numbers are `1, 2, 3...` and restart in each section by default. `section.footnotes.numbering` can be
  `'document' | 'section' | 'page'`, and `format` can be `'1' | 'a' | 'i' | '*'` (`*` gives `*, †, ‡, §`, then
  doubles them).
- The call is a superscript run in the paragraph's font, at 0.7 of its size. The marker starts the note
  with the same number, followed by a space.
- Numbers come from an engine pass in document order, like captions (adr/0078). Page numbering (`'page'`)
  needs the pages, so it uses the reference fixpoint (adr/0079).

## Placement (the engine rule)

1. A note stands at the foot of the body area of the page where its call's line ends. It sits above the
   footer, below a separator: a 0.5 pt rule a third of the width wide, with 6 pt above and 3 pt below.
2. The paginator reserves room for the notes as it places lines. A line whose notes do not fit under it
   moves to the next page, so the call and its note's first line always share a page.
3. A note too long for the room left is split by lines. The rest goes first on the next page's foot, before
   that page's own notes, under a full-width continuation separator. Orphans and widows of 2 apply inside
   notes.
4. A note that cannot start even on an empty page (taller than the body) fails with
   `render.block_too_tall`, as other blocks do.
5. Notes in a table's repeated header or footer rows are counted once, where the rows first stand.
6. With columns, notes span the full width, under all columns.
7. Notes in headers, footers, underlays and overlays are refused (`lint.footnote_place`).

This changes the paginator's room from one number to "body room minus the notes so far". `LayoutBox`
lines gain `notes: NoteId[]`. The contract change is in `contracts.md` and adr/0128.

## Output

- Each note is a paragraph flow with its own line boxes. It is drawn through the display list like any
  text, and the canvas preview shows the same thing.
- The call links to the note and the note's marker links back, using the same links as cross-references.
- Tagged PDF: each note is a `Note` element with an `ID`, and the call is a `Reference` to it (PDF/UA).
- Copying text gives the call's number, and the note's text at the foot.

## Not in this item

Endnotes (`float: endnote`, or `footnote-display`), sidenotes, `footnote-policy`, notes inside notes, and
notes in floats or absolute boxes (these become a warning and an inline note in brackets).

## Tests

- Unit: the numbering in each mode, the room reserved, a note split across two and three pages, and a call on
  a page's last line.
- Goldens: `print-footnotes` (HTML, three pages: a split note, the page mode, and `*` markers) and
  `footnotes` (template).
- Canvas check for both. Paged.js corpus documents that use `float: footnote` move from "reported" to
  "printed".
