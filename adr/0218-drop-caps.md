# 0218. Drop caps

- Status: accepted
- Date: 2026-12-21

## Context

Drop caps are planned for after launch (docs/design/model.md, editor.md "Later"). A drop cap is the
first letter of a paragraph set large, down two or more lines, with those lines set beside it.

## Decision

- Model: paragraph format `dropCap: { lines: 2-6, gap?: points (default 4) }`, also in named styles.
  Not on list items (refused: the marker would be the letter).
- Text service: the first grapheme of the first text run is held in the paragraph by a place of no
  width (`\uFFFC` plus word joiners for the rest of the cluster), so offsets, the editor's caret map
  and the text of the line keep their places. The letter is shaped on its own, with the first run's
  fonts and colour, at the size where a capital (0.7 em in the bundled fonts) spans from the first
  line's capitals to the last spanned line's baseline. The paragraph's first `lines` lines are that
  letter's width plus the gap narrower (`hang` in the paragraph setter) and start beside it, on the
  right in right-to-left text. The letter is drawn with the first line, its baseline on that of the
  last line it spans; a paragraph shorter than the letter is as tall as the letter.
- Studio: a Drop cap button in the format bar (three lines). Word export writes the paragraph
  without the drop cap, with a warning.

## Consequences

- Copying text from the PDF gives the letter apart from the rest of its word.
- A paragraph divided by a page break inside its first lines draws the letter past the break; keep
  such paragraphs together (`keepTogether`) where that matters.
- The cap-height share is fixed; a font with much taller or shorter capitals shows the letter a
  little high or low.
