# 0160. Brand fonts and font name previews

- Status: accepted
- Date: 2026-12-20

## Context

Build item 4.8 (fonts browser, brand fonts; `docs/design/fonts.md`) asks for workspace brand fonts that
"are offered in every template" and "always listed", and for a More fonts dialog whose rows are drawn in
their own fonts, loading "only the letters of each name". My fonts (adr/0144) is already shared by the
workspace, but nothing marked some of its families as the brand's. Drawing a Google Fonts name in its
face needs a font file; whole families are tens to hundreds of KB a face, and loading them from Google in
the browser would send every visitor of the dialog to Google.

## Decision

- Brand fonts are a list of family names on `workspace_settings.brand_fonts` (text array, at most 20,
  kept in the order given, no repeats). `GET .../fonts` returns them as `brand`;
  `PUT .../fonts/brand {families}` sets them and takes the `workspace: update` permission (owners and
  admins), like other workspace settings. A change is audited as `font.brand_changed`. Names are not
  checked against My fonts: a removed family simply stops being listed.
- The studio's font menu lists the brand fonts the workspace still has (built in or in My fonts) in a
  Brand group after More fonts…, before Recent and My fonts. The AI brand kit reads the same list later.
- Name previews come through the API: the Google Fonts catalog's `menu` file (a font with just the
  letters of the family's name) is fetched with the SSRF-safe fetcher from the library's file hosts
  only, at most 512 KB, and kept in memory (2,000 families, oldest dropped first). `GET
  .../fonts/library/preview?family=` serves it; library results say whether one exists (`preview`). The
  studio loads a preview only when its row scrolls into view.

## Consequences

- One migration (`0014_brand-fonts`); existing workspaces start with no brand fonts.
- The browser never talks to Google; previews cost the API one small fetch per family per process.
- Brand fonts are a workspace choice, not a template property: templates still list the fonts they use
  (`fonts`), so published versions don't change when the brand list does.
