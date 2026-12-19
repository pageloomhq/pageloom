# 0159. The formula editor, drawn by the engine

- Status: accepted
- Date: 2026-12-19

## Context

Build item 4.9 asks for the structural formula editor of `docs/specs/math-chem-design.md` section 7:
drawn by the engine (so the editor shows exactly what the PDF prints), with clicks mapped to places in
the tree, dashed boxes for empty slots, a status label, a live region and a hidden MathML mirror. Math
layout only returned glyphs and rules, with nothing to say where a caret goes. The spec placed the editor
in `packages/designer/src/math-editor`; the studio's editor code lives in `apps/web/src/editor`.

## Decision

- **Caret marks.** `layoutMath` takes an optional `marks` map from each row of the tree to a key. Rows
  in it add `mark` items to the box: the row's own box (`index` -1, with its width) and a caret place
  before each item and at the end; scripts start after their base. Marks move with their row like glyphs,
  so every structure places them without code of its own. With marks on, an empty row lays out as a
  placeholder box, and empty limits and root indexes keep their place. Drawing skips marks; without the
  option nothing changes, so PDFs and goldens are unaffected.
- **Drawing.** The studio's engine worker answers a new `formula` request (not a page layout, so the page
  layout it keeps is untouched): it lays the tree out with marks in Noto Sans Math, draws it with the
  canvas backend, and returns the bitmap and the marks in points. The editor keys rows by their path
  (`node.slot/…`), so the worker and the editor agree without sending keys.
- **Editing.** The editor keeps a `{ tree, cursor }` edit and changes it only with core's pure commands
  (`mathEdit`, 4.9b); the undo history is the list of edits. It draws the caret, selection, active slot
  and placeholders over the bitmap from the marks; a click goes to the innermost row box under it and
  the nearest caret place.
- **Accessibility.** The status label is the description of the cursor; a polite live region speaks the
  current slot (`speakMath`); a visually hidden mirror holds the formula as MathML from the engine's new
  `mathToMathml`, which the HTML importer reads back to the same LaTeX.
- **Where it shows.** Inline formulas open it in place of the LaTeX box; formula blocks open it in a
  dialog from the properties panel or a double click. It is a lazily loaded chunk of the studio.

## Consequences

- `MathItem` gains a `mark` kind and `MathLayoutOptions` a `marks` option: readers of math boxes must
  skip marks (the engine's own do).
- Chemistry keeps a text box until 4.9d.
