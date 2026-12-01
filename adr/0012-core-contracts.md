# 0012. Core contracts in code

- Status: proposed
- Date: 2026-12-01

## Context

Item 0.10 writes the interfaces of `docs/design/contracts.md` as code. Writing them showed gaps that would
have stopped the backends or the end-to-end slice (0.11). Contracts change only with a record.

## Decision

The display list and its binary form are in `@pageloom/display-list`; the layout tree, pagination, plugin and
resource contracts are in `packages/engine/src/contracts/`. `contracts.md` is updated to match:

- `GlyphRun` carries its `text`. Cluster offsets point into it; without it the PDF writer could not make text
  searchable or copyable.
- `ResourceProvider.font` takes the wanted weight and style, because a template's font entry lists several.
- `Paint` is defined in the display list as solid, linear or radial, with resolved sRGB values. `core` keeps its
  own template paints, as neither package may depend on the other.
- The engine declares the HTML shapes a plugin reads, since it cannot depend on `html`.
- The plugin schema type is TypeBox's, so `engine` depends on `@sinclair/typebox` (0.34.52, as in `core`).
- Glyph positions are relative to the box and line in a layout tree, and from the page in a display list.
- Types the document did not define are added: path data, strokes, structure roles, section setup, break
  decisions and plugin contexts. The error catalog gains the codes the document names.

**Binary form, version 1.** `PLDL`, a version byte, then fields in a fixed order, little-endian. Scalars are
64-bit floats and glyph positions 32-bit, as the contract types them. Commands are numbered by their order.
Any change to commands or fields raises the version; the decoder reads only its own. A pinned example in the
tests fails when the form changes.

**Migration.** The PDF writer and the canvas backend keep their own item types until 0.11, which moves them to
the display list. Glyph positions then become 32-bit, which may change golden snapshots.

## Consequences

- Nothing uses most of these interfaces yet. 0.11 is expected to show problems, each needing a further record.
- Pattern fills (X.1, X.4) need a new format version.
- Saves, groups and tags are not checked for balance, nor are resource lists checked against the commands. A
  backend must not rely on either.
- The decoder allocates in proportion to its input; callers that accept input from outside need a size limit.
- `TextError`, `LayoutError` and `PdfError` do not carry catalog codes yet.

## Alternatives considered

- **Text offsets into the template instead of run text:** the display list has no template.
- **A general serialization library:** a new dependency, and less control over bytes and limits.
- **JSON between threads:** larger, and typed arrays would need converting.
