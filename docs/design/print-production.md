# Bleed, crop marks and CMYK (PR.14, proposal)

Status: accepted and built: bleed and crop marks (adr/0129), CMYK (adr/0130). Differences are in the ADRs.

## What the user gets

- Templates: `page.bleed` (points) and `page.cropMarks: true`, already in the model and refused at render today.
- HTML: `@page { bleed: 3mm; marks: crop }` (CSS Paged Media; `marks: cross` is reported). Print option
  `page.bleed` and `page.cropMarks` set the same for documents without such CSS; CSS wins, as for size.
- CMYK: colours written as `cmyk(0 0.2 1 0.1)` in templates and `device-cmyk(0 20% 100% 10%)` in CSS stay
  CMYK in the PDF. `output.color: 'cmyk'` turns every other colour (RGB text, fills, gradients, PNG and JPEG
  pictures) into DeviceCMYK, for printers who ask for "CMYK only". CMYK JPEGs are embedded as they are
  (today they are refused).

## Bleed and crop marks (the engine and writer rules)

1. The page keeps its size: layout, margins and page numbers do not change. Bleed only adds room outside it.
2. The PDF page grows by the bleed and, with crop marks, by a mark area of 18 pt more on each side.
   `TrimBox` is the page, `BleedBox` is the page plus the bleed, `MediaBox` and `CropBox` hold everything.
3. Painting reaches into the bleed in three cases: the page background, underlay and overlay items, and
   boxes whose background or border touches a trim edge. Such a box's paint is extended by the bleed on the
   touching sides (the rule printers expect: "colour to the edge must run past it"). Text and pictures inside
   boxes are never moved; a picture whose box touches the edge is extended with the box, cropped as now.
4. Crop marks: 0.25 pt lines, 12 pt long, starting 3 pt beyond the bleed, at each corner of the trim box,
   in the `All` separation (registration colour) so they print on every plate. They stand outside the
   structure tree as artifacts.
5. Canvas preview draws the trim box by default, with an option to show the bleed and marks.
6. PDF/A-2b allows all of this. Signatures and linearization are unaffected.

## CMYK

7. The display list's `Color` becomes `[r, g, b] | { cmyk: [c, m, y, k] }` (a contract change, adr/0130).
   Plugins and the engine pass CMYK colours through; the canvas shows them with the naive formula below.
8. `output.color: 'cmyk'` turns every RGB colour into CMYK with full black generation:
   k = 1 − max(r, g, b), then c = (1 − r − k) / (1 − k), and the same for m and y. Pictures are converted
   pixel by pixel and stored as DeviceCMYK, Flate-compressed (JPEGs are re-encoded only in this mode). This
   is not colour-managed: it is close to what an office printer shows, not a press proof.
9. Colour-managed output (ICC profiles such as FOGRA39 or GRACoL, PDF/X-1a or PDF/X-4 with an
   `OutputIntent`) needs a CMYK profile we cannot generate in code and cannot bundle without a licence
   check. It is left out: a later item may accept the caller's own profile bytes.
10. PDF/A-2b needs a CMYK output intent for CMYK colours, and we have only the sRGB one. So with `pdfa`,
    `output.color: 'cmyk'` and any CMYK colour in the document are refused (`options.invalid` and
    `render.unsupported`) until item 9 exists.

## Not in this item

PDF/X, ICC profiles, spot colours (`Separation` other than registration), overprint, `marks: cross`,
slug areas and printer's information lines, imposition (several pages on a sheet).

## Tests

- Unit: the PDF boxes with and without bleed and marks, paint extension on each side, a box that touches
  two edges, CMYK colour parsing in templates and CSS, the conversion of colours and pictures.
- Goldens: `print-bleed` (HTML, two pages: a full-bleed cover with crop marks, a text page) and `cmyk`
  (template: CMYK colours next to their RGB ones). Rendered with pdftoppm with `-cropbox` off, so the
  marks show.
- veraPDF PDF/A-2b on the bleed file; `pdfinfo -box` for the boxes; Ghostscript `inkcov` is not
  installed, so the CMYK check reads the content stream operators (`k`, `K`, `/DeviceCMYK`).
