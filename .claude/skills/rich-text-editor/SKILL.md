---
name: rich-text-editor
description: Canvas rich text editor: typing, cursor, selection, IME, clipboard, formatting, fonts, tables, lists, headers and footers.
---

# Rich text editor

Spec: `docs/specs/rich-text-editor.md` (read the section you need). Features: `docs/design/editor.md`.
Behaviour reference: `docs/prototypes/rich-text-editor-prototype.html`. Tables and nested lists: `docs/design/tables-lists.md`. Headers and footers: `docs/design/pagination.md` ("Editing headers and footers").

## Non-negotiable rules

- **Never use contentEditable for document text.** Text is drawn by our engine; the browser only provides a
  hidden input surface (textarea or EditContext) at the caret.
- **Every change is a pure command** in `packages/core/src/commands` returning the new document, selection,
  patches and inverse patches. The designer never mutates the model directly.
- **Positions count grapheme clusters** (`Intl.Segmenter`); atomic inline nodes (fields, formulas, images,
  page numbers, references) count as one and are deleted whole.
- **Composition is sacred:** no other command runs while an input method is composing; the result is committed
  as one command on `compositionend`.
- **Bidi:** selections stored logically, caret moved visually within lines, drawn as multiple rectangles.
- **Undo grouping:** typing groups until a pause, cursor jump or formatting change; undo restores selection.
- **Speed:** the main thread handles input and the overlay only; layout runs in the worker per changed block;
  keystroke to paint under 16 ms, with an optimistic echo if the worker is late.
- **Paste** always goes through the shared HTML converter or our JSON format, never raw HTML into the model.
- **Accessibility mirror** is maintained from the first milestone; every feature updates it.
- **Word-processor behaviours** in spec section 4 (Enter on headings, empty list items, Backspace at block
  start, Tab in lists and tables, Markdown shortcuts) are requirements, not suggestions.

## Tests expected with every change

Command tests at edge positions; undo/redo property tests on random edit sequences; IME and bidi tests for
input changes; clipboard corpus for paste changes; editor golden screenshots for drawing changes;
keystroke timing for anything on the typing path.
