# 0154. Rich copy and paste in the studio

- Status: accepted
- Date: 2026-12-19

## Context

The rich text editor's clipboard (`docs/specs/rich-text-editor.md`, section 7) copies our own blocks
and pastes HTML from Word, Google Docs and the web "through the native HTML converter". The studio
(`apps/web`) could not use `@pageloom/html`: the dependency rules (`scripts/check-deps.ts`) left it
out.

## Decision

- `apps/web` may depend on `@pageloom/html`. It is loaded with a dynamic import on the first HTML
  paste (`apps/web/src/editor/html-paste.ts`), so its parser and CSS code stay out of the editor's
  first load. That chunk has its own size budget (90 KB Brotli, `paste` in
  `apps/web/scripts/size-budget.ts`). `@pageloom/engine` is marked `"sideEffects": false` so the
  converter's two small engine imports do not pull the whole engine into the chunk.
- **Copy** writes `text/plain` (a cell selection as tab-separated lines), `text/html` (headings,
  paragraphs, lists, tables, emphasis and links) and `application/x-pageloom+json`
  (`{ pageloom: 1, blocks }`). The JSON also rides in the HTML as a `data-pageloom-fragment`
  attribute (base64), for browsers that drop custom clipboard types.
- **Paste** takes, in order: Ctrl+Shift+V as plain text; our JSON; a picture file (uploaded through
  the assets pipeline); a tab-separated grid or a single HTML table into the table at the caret,
  from the caret's cell, adding rows; other HTML through the converter; a tab-separated grid as a new
  table; Markdown (headings, nested lists, checklists, quotes, bold, italic, links) when the text
  looks like it; otherwise plain text.
- Pasted HTML keeps structure (headings with their level and menu style, lists with kind and level,
  alignment, tables with merges) and emphasis (bold, italic, underline, strike, scripts, colour other
  than black, highlight, links with the studio's link look). It does not keep the source's fonts,
  sizes, spacing, borders or named styles: the document decides those.
- Pasted blocks get new IDs. Text at the ends joins the caret's paragraph, as word processors do.

## Consequences

- Pictures inside pasted HTML (web links, `data:` and `blob:` sources) are left out until the asset
  import from links is wired to paste; a picture file on the clipboard is pasted.
- Each paste is one undo step. A grid pasted outside a table becomes a new table with the caret
  after it.
- Copying part of a block and pasting it into text runs on as text, whatever the block's kind; into
  an empty paragraph, a heading, list item or quote takes the paragraph's place.
