# Rich text editor · Spec

Status: proposed · Feature list: `docs/design/editor.md` · Prototype: `docs/prototypes/rich-text-editor-prototype.html`
(live: https://claude.ai/artifact/VA268dAqSM1j3wQUoTBtJv)

A Google Docs-level editor for document mode, drawn by our own engine on canvas, so what is typed is exactly
what prints. The browser's own editing (contentEditable) is never used for document text.

## 1. Goals

- Typing, selection and formatting that feel like Google Docs or Word.
- Exact WYSIWYG: the editor draws through the same layout engine and display list as the PDF.
- Every script and input method: Latin, CJK, Indic, Arabic, Hebrew, Thai, emoji; right-to-left and mixed text.
- Keystroke to screen within one frame (16 ms); no main-thread blocking.
- Accessible: screen readers, keyboard-only use.

## 2. Architecture

| Part | Where | Responsibility |
|---|---|---|
| Document model and commands | `packages/core` | Blocks, runs, marks; pure commands with inverse patches |
| Layout and text | `packages/engine` (Web Worker) | Incremental layout of changed blocks; glyph positions for hit testing and caret |
| Editor controller | `packages/designer` (main thread) | Input, selection state, caret and selection overlay, menus |
| Input surface | `packages/designer` | Hidden textarea (or EditContext where supported) placed at the caret |
| Accessibility mirror | `packages/designer` | Hidden DOM text mirror with ARIA for screen readers |

**Keystroke path:** input event → command in the controller → patch sent to the worker → worker re-lays out
the paragraph, returns line boxes and glyph positions (typed arrays) and a bitmap tile → controller moves the
caret overlay and swaps the tile. Budget: under 16 ms for a normal paragraph. If the worker misses a frame, the
controller draws an **optimistic echo** (the typed characters in the overlay at the caret) until the tile arrives.

## 3. Model

- Blocks and runs as in `docs/design/model.md`; paragraph styles and marks as in `editor.md`.
- **Atomic inline nodes:** field chips, inline formulas, inline images, page number, reference, `now`. The cursor
  moves over them as one unit; Backspace deletes them whole; double-click opens their editor.
- **Positions:** `{ path: [blockId...], offset }` where offset counts grapheme clusters (via `Intl.Segmenter`),
  atomic nodes counting as one. Positions survive edits through patch mapping.
- **Selection:** anchor and focus positions; table cell-range selection; node selection for atomic nodes and
  whole blocks (images, tables).
- **Pending marks:** toggling bold with an empty selection applies to the next typed text.

## 4. Commands (pure, in `packages/core/src/commands`)

`insertText`, `deleteBackward`, `deleteForward`, `deleteWordBackward`, `deleteSelection`, `splitBlock`,
`joinBlocks`, `toggleMark`, `setMarks`, `clearFormatting`, `setBlockType`, `setStyle`, `setAlign`, `setIndent`,
`setLineSpacing`, `toggleList`, `indentList`, `outdentList`, `insertField`, `insertFormula`, `insertImage`,
`insertLink`, `removeLink`, `insertPageBreak`, `insertTable`, `tableInsertRow/Column`, `tableDeleteRow/Column`,
`tableMergeCells`, `tableSplitCell`, `pasteFragment`, `replaceAll`.

Each returns `{ doc, selection, patches, inversePatches }`. **Undo grouping:** consecutive typing in one block
groups until a pause (about 1 second), a word boundary after a pause, a cursor jump or a formatting change.

**Behaviours to match word processors:**
- Enter at the end of a heading creates Normal text; Enter in an empty list item leaves the list.
- Backspace at the start of a list item or heading first removes the list or heading, then joins.
- Tab and Shift+Tab indent and outdent list items; in tables they move between cells; elsewhere Tab inserts a
  tab character aligned to tab stops.
- Markdown shortcuts at the start of a paragraph: `# `, `## ` … `###### `, `- `, `* `, `1. `, `> `, `[] `.
- Two opening braces open the field picker; `/` at the start of an empty line opens the command menu.

## 5. Input

- **Surface:** a hidden textarea positioned at the caret (so input method candidate windows appear in the right
  place), or the browser's EditContext API where available.
- **Events:** `beforeinput` input types mapped to commands (`insertText`, `insertReplacementText`,
  `deleteContentBackward`, `deleteWordBackward`, `insertParagraph`, `insertFromPaste`, `historyUndo` …);
  `keydown` only for navigation and shortcuts.
- **Composition (input methods):** on `compositionstart` remember the range; on `compositionupdate` show the
  composing text inline with an underline (drawn by the overlay, then by the engine); commit on
  `compositionend` as one command. Never apply other commands mid-composition.
- **Mobile:** the same hidden input keeps virtual keyboards, autocorrect and dictation working; selection
  handles drawn by the overlay.
- **Shortcuts:** Ctrl or Cmd with B, I, U, K (link), Z, Y and Shift+Z, A, C, X, V, Shift+V (plain paste), F
  (find), H (replace), Enter (page break), Shift+Enter (conditional page break, "if less than 40 mm left"); Alt+Shift+number for heading levels; platform-correct modifiers.

## 6. Caret and selection

- Caret positions only at grapheme-cluster boundaries; never inside an Indic conjunct or between a base and
  its combining marks.
- **Bidi:** arrow keys move visually within a line by default (platform convention), across direction
  boundaries with two caret positions where needed; selection is stored logically and drawn as several
  rectangles in mixed-direction lines.
- Up and Down keep a goal x across lines and pages; Home and End go to visual line edges; Ctrl or Alt with
  arrows move by word (word boundaries from `Intl.Segmenter`); Page Up and Down move by a screen.
- Mouse: click, drag, Shift+click to extend, double-click word, triple-click paragraph; drag-select across
  pages and into tables (switching to cell selection).
- Caret blinks; hidden when a range is selected; scrolled into view after every command.

## 7. Clipboard

- **Copy and cut** write `text/plain`, `text/html` and `application/x-pageloom+json` (exact blocks and runs).
- **Paste** in order of preference: our own JSON → HTML through the native HTML converter (cleaning Word and
  Google Docs markup, keeping structure and styles, mapping to named styles where possible) → plain text
  (lines to paragraphs; Markdown detected and converted when it looks like Markdown).
- Images pasted from the clipboard go through the images pipeline as assets.
- Shift+Ctrl+V pastes as plain text; paste of fields keeps them as field chips when copied from Pageloom.

## 8. Blocks inside the flow

- Lists: multi-level with custom number formats, restart and continue numbering.
- Tables: full model and editing in `docs/design/tables-lists.md`: grid insert, typing and line breaks in cells, Tab navigation (Tab in the last cell adds a row), cell-range selection, rows and columns, merge and split with span maintenance, column resizing, paste from spreadsheets, header rows repeated on every page by default.
- Nested lists: levels with Tab/Shift+Tab, per-level bullets and numbering, Enter and Backspace stepping out one level (`tables-lists.md`).
- Images and other blocks: selected as a node, resized with handles, keyboard deletion, captions.
- Inline formulas: Enter or double-click opens the formula editor in place; Escape returns to text.
- Links: Ctrl+K dialog; hover card with open, edit, remove.

## 8a. Fonts and sizes

The font menu, More fonts dialog and size control follow `docs/design/fonts.md` (Font picker). Font and size
are marks (`font`, `size`); line height grows to the largest size on each line; fonts load on first use
through the ResourceProvider, and the editor re-measures affected blocks once they load (never blocking typing).

## 8c. Page setup

Page setup dialog, rulers with draggable margins, validation, live reflow and table refitting are specified in
`docs/design/pagination.md` ("Page setup in the editor"); each change is an undoable command
(`setPageSetup`, `setMargin`).

## 8b. Headers and footers

Editing behaviour, options bar, variants, insert menu, layout rules, model and tests are specified in
`docs/design/pagination.md` ("Editing headers and footers"). The same editor, commands, undo and
accessibility mirror work inside headers and footers; the body is read-only while a header or footer is
being edited.

## 9. Tools

Find and replace (match case, whole words, all occurrences highlighted), word and character count, outline
panel from headings, table of contents block. Phase 5: spell check with bundled dictionaries (browser spelling
does not work on canvas), comments anchored to ranges, suggestion mode (tracked changes), real-time
co-editing by mapping commands onto a CRDT (Yjs), version history.

## 10. Rendering

Canvas tiles per page from the worker (OffscreenCanvas); caret, selection, composition underline, drag
handles and menus in a light DOM overlay; device-pixel-ratio aware; zoom shows scaled tiles instantly, then
sharp re-renders; only visible pages are drawn.

## 11. Accessibility

A visually hidden DOM mirror of the current block and its neighbours with `role="textbox"`,
`aria-multiline="true"`, headings and lists marked up, kept in sync with the selection, so screen readers read
and navigate text; live region announcements for formatting changes; full keyboard operation; visible focus;
high-contrast selection colours.

## 12. Testing

| Kind | What |
|---|---|
| Commands | Every command from defined start states, including edge positions and atomic nodes |
| Property | Random edit sequences keep the model valid; undo after any sequence returns the exact previous document; redo restores it |
| Input methods | Playwright with simulated composition for Chinese, Japanese and Korean; Hindi and Arabic typing |
| Caret and bidi | Caret positions and visual movement in mixed English, Arabic and Hindi lines |
| Clipboard | Paste corpus from Word, Google Docs, web pages and email; fuzzed HTML |
| Visual | Golden screenshots of editor states (selection, composition, lists, tables) |
| Speed | Keystroke-to-paint timing in CI on long documents |
| Accessibility | Screen reader smoke tests, axe checks on the mirror and menus |

## 13. Milestones

| Milestone | Delivers | Check | Phase |
|---|---|---|---|
| E0 | Glyph positions for hit testing and caret, incremental block layout | Hit tests correct in mixed English and Arabic | 1 (1.12) |
| E1 | Typing, deleting, Enter, caret movement, mouse selection in paragraphs (Latin) | Matches the prototype; keystroke < 16 ms | 4 |
| E2 | Marks (including font and size), font menu, More fonts dialog, size control, styles, alignment, undo grouping, plain-text clipboard | Undo property tests pass; fonts load without blocking typing | 4 |
| E3 | Nested lists, links, field chips, inline formulas, Markdown shortcuts, slash menu | Behaviours in section 4 and tables-lists.md | 4 |
| E4 | Full tables (tables-lists.md) and images in the flow, rich paste from Word, Google Docs and spreadsheets | Paste corpus passes; table pagination golden tests | 4 |
| E5 | Input methods, complex scripts, bidi caret and selection | Native-speaker checks; IME tests pass | 4 |
| E6 | Accessibility mirror, keyboard-only use | Screen reader smoke tests | 4 |
| E7 | Find and replace, word count, outline, table of contents | Tool tests | 4 |
| E7b | Header and footer editing: double-click entry, options bar, variants, page numbers, running titles, fields | Variant golden tests and editor tests | 4 |
| E8 | Spell check, comments, suggestion mode, co-editing | Phase 5 tests | 5 |

## 14. Risks

| Risk | Mitigation |
|---|---|
| Input method and bidi edge cases | E5 dedicated milestone; native-speaker testing; Latin-first release if needed |
| Worker round-trip exceeds a frame | Optimistic echo in the overlay; paragraph-level incremental layout |
| Paste from Word is messy | Shared HTML converter, corpus tests, plain-text fallback |
| Accessibility of a canvas editor | Mirror DOM from E1 onward, not bolted on at the end |
