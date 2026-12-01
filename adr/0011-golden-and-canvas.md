# 0011. Golden snapshots with mupdf, and canvas compared with the PDF

- Status: proposed
- Date: 2026-12-01

## Context

`docs/design/testing.md` asks for golden tests (mupdf, pixelmatch) and for proof that the canvas preview
matches the PDF (Playwright). Item 0.9 builds both, for a mixed-script page.

## Decision

**Golden tests.** `bun run golden` rasterizes each case's PDF with mupdf at 2 pixels per point on white and
compares it with `tests/golden/<case>/snapshots/page-N.png`. Any differing pixel fails, as do missing and
extra pages. `bun run golden:approve <case>` replaces one case's snapshots; a person runs it after looking at
the pages. Until templates render (0.11), cases build their pages in code (`scripts/golden-cases.ts`).

**Canvas backend.** `drawPage` fills rectangles and HarfBuzz glyph outlines on a canvas passed in. It measures
nothing and needs no installed fonts. It takes the PDF writer's items until 0.10 introduces the display list.

**Canvas against PDF.** `bun run check:canvas` draws each case in Playwright's headless Chromium and compares
it with mupdf's rendering of the PDF:

- Both are drawn at 4 pixels per point and averaged down to 2, because the renderers smooth edges and place
  glyphs between pixels differently.
- pixelmatch threshold 0.3; at most 4 differing pixels in any 16 pixel tile.
- The average colour of any tile may differ by at most 6 levels of 255.
- Each run also checks that a glyph moved by 1 pt (11 places per page) and a colour changed by 40 levels
  are reported.

**Licences.** mupdf is AGPL-3.0-or-later. Only `@pageloom/testing` may depend on it, and no package may ship
`testing`; `check:deps` enforces both.

## Measured (Chromium 159, mupdf 1.28.6)

| Page | Same page: worst tile, colour | Glyph moved 1 pt: least worst tile |
|---|---|---|
| mixed-script | 1 pixel, 3.6 levels | 10 pixels |
| stack-and-row | 1 pixel, 3.5 levels | 7 pixels |

Drawn at the compared resolution without averaging (threshold 0.4), the stack-and-row page differed from
itself by up to 26 pixels in a tile, the same as its least visible moved glyph.

## Consequences

- What the canvas check can miss: changes smaller than the limits, such as a moved dot or comma, a shift well
  under 1 pt, or a slightly wrong colour on thin text. Golden tests compare exactly, but only the PDF.
- mupdf rounds colours down where the canvas rounds to nearest, so flat areas can differ by one level.
- A new mupdf, Chromium or HarfBuzz version can change pixels; snapshots then need review and approval.
- The browser is installed with `bun run browser:install`.
- mupdf also gives the first independent PDF reader in CI.

## Alternatives considered

- **Allowing a share of differing pixels on the whole page:** one wrong glyph is a tiny share.
- **pixelmatch's smoothing detection:** it also ignored moved glyph edges.
- **The installed Chromium:** its version differs between machines.
- **Rendering the PDF in the browser:** compares one reader with itself and needs another dependency.
