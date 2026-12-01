# 0017. Font embedding permissions

- Status: proposed
- Date: 2026-12-01

## Context

`docs/design/fonts.md` says fonts that forbid embedding are rejected, ones for preview only warned about, and
ones that forbid subsetting embedded whole. A font states this in the `fsType` flags of its `OS/2` table.

## Decision

`contracts.md` is updated to match.

- `@pageloom/pdf` reads the flags (`embeddingPermission`), for itself and for the engine.
- Restricted embedding, and embedding of bitmaps only (the writer embeds outlines), forbid a font. The engine
  fails with `resource.font_forbidden` when such a font enters a chain, before layout; no other font replaces
  it. The writer refuses to set text in it.
- Where several usage flags are set, the one that allows most counts.
- Preview and print only: embedded, with the warning `resource.font_preview_only`.
- No subsetting: the whole file is embedded under its own name, with the warning `resource.font_whole`.
- A font without an `OS/2` table restricts nothing.
- Only single font files are read. A collection, a web font or a damaged table fails with
  `resource.font_invalid`.

## Consequences

- A document that rendered with a forbidding font now fails. None of the bundled fonts is affected.
- A whole font can make a document much larger.
- The check trusts the flags. Whether a licence allows more or less is the font owner's matter.
- Uploaded fonts are also to be checked on upload (item 3.8).

## Alternatives considered

- **Replacing a forbidding font with the style's fallback:** a document would change its look without the
  template's owner having chosen it.
