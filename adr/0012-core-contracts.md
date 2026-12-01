# 0012. Core contracts in code

- Status: accepted
- Date: 2026-12-01

## Context

Item 0.10 writes the interfaces of `docs/design/contracts.md` as code. Writing them showed gaps that would
have stopped the backends or the end-to-end slice (0.11). Contracts change only with a record.

## Decision

The display list and its binary form are in `@pageloom/display-list`; the layout tree, pagination, plugin and
resource contracts are in `packages/engine/src/contracts/`. `contracts.md` is updated to match:

- `GlyphRun` carries its `text`. Cluster offsets point into it; without it the PDF writer could not make text
  searchable or copyable.
- `ResourceProvider.font` and `fallbackFonts` take the wanted weight and style, because a template's font entry
  lists several.
- `Paint` is defined in the display list as solid, linear or radial, with resolved sRGB values. `core` keeps its
  own template paints, as neither package may depend on the other.
- The engine declares the HTML shapes a plugin reads, since it cannot depend on `html`.
- The plugin schema type is TypeBox's, so `engine` depends on `@sinclair/typebox` (0.34.52, as in `core`).
- Glyph positions are relative to the box and line in a layout tree. In a display list all geometry and paint
  is in the current user space, which transforms change. Anchors have a point.
- Types the document did not define are added: path data, strokes, structure roles, section setup, break
  decisions and plugin contexts. The error catalog gains the codes the document names.

A review of the first version found that plugins could not do their work. The contracts now say:

- A layout box records its block type, which selects the plugin to split and draw it, and carries the data its
  plugin prepared. The engine does not check that data. The paginator splits boxes through its context.
- A plugin's `draw` paints the box's own graphics; the engine draws text lines and child boxes.
- Headers, footers, underlays and overlays have a fixed height and are laid out per page after counting, which
  makes "Page X of Y" possible.
- Plugins declare their resources, which are loaded first. Their methods are synchronous and get loaded
  resources, a text service and resolved styles.
- Plugins receive blocks in their stored shape (`StoredBlock`), so built-in blocks need no wrapping.
- Keep rules include all flow options and separate top and bottom row minimums; the trace can record
  `break-if-less-than`.
- A run's first cluster starts at 0, and no cluster offset splits a character.

### Added after a second review

- The engine replaces `field`, `pageNumber` and `pageCount` runs with text before calling a plugin. Custom block
  properties cannot show page numbers; passing numbers to plugins was rejected to keep one place that formats
  them.
- Plugins request every string they will set, so fonts for data in other scripts are loaded.
- A layout box lists the rows to repeat. Its plugin leaves them out of later parts; the paginator copies and
  places them.
- Boxes are positioned from their parent's top-left corner, padding included, and boxes placed on a page from the
  page's. The engine sets headers, footers, underlays and overlays after counting pages.
- Boxes that only hold others have the reserved type `@group`.
- A run may have no glyphs.

**Binary form, version 1.** `PLDL`, a version byte, then fields in a fixed order, little-endian. Scalars are
64-bit floats and glyph positions 32-bit, as the contract types them. Commands are numbered by their order.
Any change to commands or fields raises the version; the decoder reads only its own. A pinned example in the
tests fails when the form changes.

**Migration.** The PDF writer and the canvas backend keep their own item types until 0.11, which moves them to
the display list. Glyph positions then become 32-bit, which may change golden snapshots.

## Consequences

- Nothing uses most of these interfaces yet. 0.11 is expected to show problems, each needing a further record.
- A header or footer whose height would differ between pages is rejected.
- `ResolvedStyle` is small: decorations, indents, tab stops and lists are added in 1.2 and 1.3.
- Page numbers in body text (2.6) and a `last` variant of another height (2.3) are left to those items.
- Pattern fills (X.1, X.4) need a new format version.
- Saves, groups and tags are not checked for balance, nor are resource lists checked against the commands. A
  backend must not rely on either.
- The decoder allocates in proportion to its input; callers that accept input from outside need a size limit.
- `TextError`, `LayoutError` and `PdfError` do not carry catalog codes yet.

## Alternatives considered

- **Text offsets into the template instead of run text:** the display list has no template.
- **A general serialization library:** a new dependency, and less control over bytes and limits.
- **JSON between threads:** larger, and typed arrays would need converting.
