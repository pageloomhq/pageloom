# 0011. Golden snapshots with mupdf, and canvas compared with the PDF

- Status: accepted; rasterizing scale and the one-page rule changed by 0013
- Date: 2026-12-01

## Context

`docs/design/testing.md` asks for golden tests (mupdf, pixelmatch) and for proof that the canvas preview
matches the PDF (Playwright). Item 0.9 builds both, for a mixed-script page.

## Decision

**Golden tests.** `bun run golden` rasterizes each case's PDF with mupdf at 2 pixels per point on white and
compares it with `tests/golden/<case>/snapshots/page-N.png`. Any differing pixel fails, as do missing and
extra pages, a case with no pages, and snapshots that no case checks (unfiltered runs). Anything mupdf
reports, or any repair it makes, fails the run, because it otherwise reads damaged files and carries on.
`bun run golden:approve <case>` replaces one case's snapshots; a person runs it after looking at the pages. It
is a separate script that `bun run golden` cannot reach. Until templates render (0.11), cases build their pages
in code (`scripts/golden-cases.ts`).

**Canvas backend.** `drawPage` fills rectangles and HarfBuzz glyph outlines on a canvas passed in. It measures
nothing and needs no installed fonts, and rejects what the PDF writer rejects (`packages/pdf/src/check.ts`). It
takes the PDF writer's items until 0.11 moves it to the display list (ADR 0012).

**Canvas against PDF.** `bun run check:canvas` draws each case in Playwright's headless Chromium and compares
it with mupdf's rendering of the PDF:

- Both are drawn at 4 pixels per point and averaged down to 2, because the renderers smooth edges and place
  glyphs between pixels differently.
- pixelmatch threshold 0.3; at most 2 differing pixels in any 16 pixel tile. Tiles overlap by half.
- The average colour of any tile may differ by at most 6 levels of 255.
- Each run also checks that these are reported on every page: a glyph moved by 1 pt (11 places), each of the
  6 smallest glyphs removed and moved by 1 pt, and a colour changed by 40 levels.
- A case must render exactly one page.

**Licences.** mupdf is AGPL-3.0-or-later. Only `@pageloom/testing` may depend on it, also under another name or
from the root manifest, and no package may ship `testing`; `check:deps` enforces both.

## Measured (Chromium 159, mupdf 1.28.6)

Differing pixels in the worst tile, on the development machine. The smallest glyphs are those under 8 pt², such
as Arabic dots, commas and full stops.

| Page | Same page | Least for a removed glyph | Least for a glyph moved 1 pt |
|---|---|---|---|
| mixed-script | 1 (colour 3.6 levels) | 6 (all 272 visible glyphs) | 9 (43 smallest) |
| stack-and-row | 1 (colour 3.5 levels) | 4 (37 smallest) | 6 (37 smallest) |

## Consequences

- What the canvas check can miss: changes smaller than the limits, such as a shift well under 1 pt, or a
  slightly wrong colour on thin text. The figures cover these two pages only; smaller text leaves less margin.
  Golden tests compare exactly, but only the PDF.
- The limit of 2 is one pixel above what an unchanged page measured. If another machine measures more, the
  check fails and the method needs another look.
- mupdf rounds colours down where the canvas rounds to nearest, so flat areas can differ by one level.
- A new mupdf, Chromium or HarfBuzz version can change pixels; snapshots then need review and approval.
- The browser is installed with `bun run browser:install`.
- mupdf also gives the first independent PDF reader in CI.

## Alternatives considered

- **Allowing a share of differing pixels on the whole page:** one wrong glyph is a tiny share.
- **pixelmatch's smoothing detection:** it also ignored moved glyph edges.
- **The installed Chromium:** its version differs between machines.
- **Rendering the PDF in the browser:** compares one reader with itself and needs another dependency.
