# 0144. Workspace fonts: uploads and the Google Fonts library

- Status: accepted
- Date: 2026-12-18

## Context

Build item 3.8, part c (fonts design: uploaded fonts and Google Fonts "copied into the workspace once;
rendering never depends on Google"). The engine resolves a template font by family through the
resource provider; until now only the bundled Noto fonts were there.

## Decision

- **Storage:** a font face is an `asset` row of kind `font` (one row per file; `name` is the family,
  new columns `font_weight` and `font_style`), deduplicated by the SHA-256 of the file per workspace,
  stored once in storage folder `fonts`. Source `upload` or `google` (the source check gains
  `google`). Soft delete, refused with 409 `FONT_IN_USE` while a published version names the family
  with a source other than `builtin`.
- **Upload** `POST /v1/workspaces/:w/fonts` (multipart, 30 MB): TrueType or OpenType from the bytes;
  family, weight and style from the `name` and `OS/2` tables (`family` may rename it); fonts whose
  `fsType` forbids embedding are refused (`font_embedding_forbidden`). Preview-only and
  no-subsetting fonts are accepted and handled when embedded, as the engine already does.
  Collections (`font_collection`) and WOFF/WOFF2 (`font_web_format`) are refused for now: WOFF2 needs
  a Brotli and glyph-transform decoder, which is a new dependency to approve.
- **Google Fonts library** `GET .../fonts/library` (search by name, category and script, popularity
  or A to Z) reads the Google Fonts Developer API catalog (`GOOGLE_FONTS_API_KEY`; without it 503
  `FONT_LIBRARY_UNAVAILABLE`), fetched through `safeFetch` at most once a day per process, a stale
  copy kept if a refresh fails. `POST .../fonts/library { family, styles? }` copies the family's
  static TTF faces once, only from `GOOGLE_FONTS_FILE_HOSTS` (default `fonts.gstatic.com`) over
  https. The key is never logged or echoed.
- **Rendering:** the preparation stage (adr/0143, now `src/common/prepare.ts`) reads the faces of
  every template family whose source is not `builtin` (deleted faces too, so published versions keep
  rendering) and hands them to the render (`RenderRequest.fonts`, sent once to each pool thread). The
  worker's provider answers such a family from the workspace faces and everything else, including
  script fallback, from the bundled fonts. A family the workspace lacks is `resource.font_missing`
  (422).
- **Permissions and audit:** editors and `templates` keys add and delete; members and `read` keys
  list, search and download. Audited: `font.uploaded`, `font.added` (once per family copy),
  `font.deleted`.

## Consequences

- Workspace brand fonts, the picker's My fonts and Recent lists are frontend work on top of this
  list. WOFF2 uploads and font collections wait for a decoder dependency.
- The Google Fonts key is a deployment setting for the owner.
