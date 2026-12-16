# 0124. Colour emoji from COLR version 0 fonts, drawn as filled paths

- Status: accepted
- Date: 2026-12-16

## Context

PR.12d (1.0). Emoji had no font (`Zsye` was an expected failure of the corpus). The user chose Twemoji Mozilla
(COLR/CPAL version 0) over Noto Color Emoji (COLR version 1, which needs gradients and compositing). PDF
viewers don't draw COLR layers of an embedded font, and the canvas draws outlines from HarfBuzz, so both would
show the empty base glyph.

## Decision

- **Asset:** `assets/fonts/TwemojiMozilla-Regular.ttf` (twemoji-colr v0.7.0, unchanged), family "Twemoji
  Mozilla", script `Zsye`. The art is CC BY 4.0 and the build code is Apache 2.0 (`TwemojiMozilla-LICENSE.txt`).
  The print package ships it with the other assets.
- **Layers in layout:** `loadFont` reads COLR v0 and CPAL palette 0 (`text/colour.ts`). When a line is placed,
  each colour glyph of its runs adds its layers to the line's new `shapes` (a contract change: `LineBox.shapes`,
  `ColourShape`). Each layer is the layer glyph's HarfBuzz outline as a path, filled with the palette colour or,
  for index 0xFFFF, the text's own paint. `drawPage` draws them right after the line's runs.
- **Text stays text:** the run keeps the base glyph, whose outline is empty, so search, copy, tags and
  ToUnicode are unchanged. The PDF writer and the canvas need no change, and nothing goes around the display list.
- **Choosing the font:** a character with U+FE0F (emoji presentation) or U+20E3 (keycap) takes a `Zsye` font
  before any other, even the style's own, and doesn't stay in the font before it. Other characters choose as
  before (pictographs from U+1F000 prefer `Zsye`).
- **Canvas self-test:** glyphs that are drawn by their layers are left out of the "glyph removed or moved" checks.

## Consequences

- Each emoji is drawn as up to a few dozen paths each time it appears. Files with many emoji grow. A form
  XObject per emoji is a possible later optimisation.
- COLR version 1, sbix and CBDT fonts are drawn without colour. Bold or italic emoji use the regular face and
  warn `resource.face_substituted`, as any font with one face does.
- Documents that show the emoji should credit Twemoji (CC BY 4.0).
