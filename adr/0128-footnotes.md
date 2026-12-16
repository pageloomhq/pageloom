# 0128. Footnotes

- Status: accepted
- Date: 2026-12-16

## Context

PR.13a (1.x). Books, reports and papers need notes at the foot of the page where they are called, and print
CSS writes them as `float: footnote` (CSS GCPM, Paged.js). The design is `docs/design/footnotes.md`; the
user approved it, with numbers restarting per section by default.

## Decision

- **Model:** a run `{ r: 'footnote', runs }` in body text only. `lint.footnote_place` refuses one in a
  header, footer, underlay, overlay, or inside another note. A section sets `footnotes: { numbering:
  'document' | 'section' | 'page', format: '1' | 'a' | 'i' | '*' }`; the default is section and `1`.
- **Engine:** a resolve pass turns each footnote into a `ref` (number) and a note paragraph after the body
  (id `<block>.note<k>`, style `footnote` if the template has one, else 9 pt, orphans and widows 2), behind
  a `horizontalRule` a third of the width wide. Page numbering settles in the same loop as page references.
- **Paginator:** `PaginateContext.notes` names the note boxes and the rule, which leave the flow. A line is
  placed only if its notes fit under it, counting only the first two lines of its last note; a note that
  does not fit is divided and goes on first at the next foot, under a full-width rule. While text is still to
  come, a continuation takes at most half the page. A note too tall for an empty page fails with
  `render.block_too_tall`.
- **Output:** calls are superscript links to the note; the note's marker links back. Each note is tagged
  `Note` with an `/ID`, listed in the structure tree's `/IDTree` (PDF/UA 7.9).
- **HTML:** `float: footnote` makes a footnote run; a note inside a note is reported and set inline.

## Differences from the design

- `::footnote-call`, `::footnote-marker` and `@footnote` are not read; they are reported as unsupported.
- The rule is a `horizontalRule` block, not a separate line style.
- Calls are not tagged `Reference`; the link annotation carries the relation.
- The half-page cap on continuations is new, so a long note cannot push the text off several pages.

## Consequences

The paginator's room is the body room minus the notes placed so far. Templates without footnotes take none of
the new paths and give identical bytes.
