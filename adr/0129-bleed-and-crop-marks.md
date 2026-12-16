# 0129. Bleed and crop marks

- Status: accepted
- Date: 2026-12-16

## Context

PR.14 (1.x). Printers ask for colour that reaches the edge to run past the cut (bleed), and for lines that
show where to cut (crop marks). The model had `page.bleed` and `page.cropMarks` since 2.1 but the engine
refused them. Design: `docs/design/print-production.md`, approved by the user.

## Decision

- **Layout does not change.** The page is the trim box; bleed and marks only add room outside it.
- **Display list (format 4):** `DisplayList.print?: { bleed, marks: 'none' | 'crop' }`. Bleed is at most
  72 pt. A roll (continuous page) refuses bleed and marks.
- **Paint into the bleed:** while drawing, a filled or clipping axis-aligned rectangle that touches a trim
  edge (within 0.01 pt), outside any transform, is pushed out by the bleed on the sides it touches. This
  covers page-wide backgrounds, underlays, positioned boxes and blocks with backgrounds at the edge.
  Text, strokes and pictures are not moved.
- **PDF:** boxes keep the page's own coordinates: `TrimBox [0 0 w h]`, `BleedBox` grown by the bleed,
  `MediaBox` and `CropBox` grown by the bleed plus 18 pt for marks, with negative origins. Content,
  links and destinations need no shift.
- **Crop marks:** 0.25 pt lines, 12 pt long, 3 pt beyond the bleed at each corner, in a `Separation /All`
  colour space (registration) with a `DeviceGray` alternate, so PDF/A-2b with the sRGB intent stays valid.
  Marked as artifacts in tagged files.
- **HTML:** `@page { bleed; marks }` (CSS Paged Media; `bleed: auto` is 6 pt with marks); `marks: cross` is
  reported. Print options `page.bleed` and `page.cropMarks` (CLI `--bleed`, `--crop-marks`) win over the
  CSS, as the other page options do.
- **Canvas:** shows the trim box only, so the `print-bleed` golden is left out of the canvas check.

## Differences from the design

- Options win over CSS (the design said CSS wins), to match size and margins.
- Pictures that touch the edge are not stretched into the bleed; a full-bleed picture needs a later item.

## Consequences

Display lists stored in format 3 are no longer read (the format check refuses them, as for 3). A page
without bleed or marks gives the same PDF as before.
