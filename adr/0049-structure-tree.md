# 0049. The structure tree

- Status: accepted
- Date: 2026-12-06

## Context

The display list carries `beginTag` and `endTag`, and blocks tag their boxes through `tags()`. The writer accepted
and dropped them. Item 1.8 makes a PDF whose reading order, headings, figures and artifacts are available to
screen readers, search and copy (docs/design/engine.md, guarantee 5: the structure tree is always built).

## Decision

- Each piece of content (a run of text, a path, an image) is marked: `/<Role> << /MCID n >> BDC ... EMC` inside an
  element, or `/Artifact BMC ... EMC` inside none, or inside an artifact. Marks are numbered on each page.
- The tags of a page form a tree on their own, and are joined to the document's only once the page is accepted: a
  page that is refused leaves nothing behind. The elements hang from one `Document` element.
- Nesting of tags is the nesting of elements. A tag opened inside an artifact makes no element. Tags must pair up
  within a page, nest at most 256 deep, and hold alternative text and language of whole characters.
- Each page has `/StructParents` and `/Tabs /S`; the parent tree maps each marked piece to its element. The catalog
  names the tree and says `Marked true`. Without `tagged: false` as an option, every file has the tree.
- A plugin with `decorative: true` paints only background and border: the engine draws that as an artifact. Stacks,
  rows, grids and tables are such.
- Limits: 500,000 elements and 2,000,000 marked pieces in a document, with a clear error. At the limit the tree held
  about 360 MB; 2,000,000 elements took 1.5 GB.
- Only the standard structure types are written, so no role map is needed. Elements with no content, and none that
  has, are left out. A page is stopped as its tags come, once the document's room for them is used.
- The parent tree is a balanced number tree: 200 pages to a node under one root. The document element's list of
  children is one array, as long as the document has top-level elements.
- An element split between pages is one element on each. Headers, footers, underlays and overlays are artifacts but
  not yet marked as pagination artifacts of a kind.

## Consequences

- Links are not elements of the tree, and their annotations are not tied to it (PDF/UA wants both): that needs tags
  within lines of text.
- Tables are one element for now: rows, cells and header scope come with the next slice.
- Alternative text is carried when a tag has it, and no block gives it yet.
