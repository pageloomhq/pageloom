# 0180. Print-only and screen-only blocks as PDF optional content

- Status: accepted
- Date: 2026-12-20

## Context

5.8 lists print-only and screen-only layers: a "Pay online" button that should not print, or a
cutting guide, a remittance slip or a "Copy" mark that should only print. PDF's optional content
groups (OCGs) do this with usage settings that the viewer applies by event (`/AS`).

## Decision

- Any block may set `layer: 'print' | 'screen'` (model, additive). The engine wraps the block's
  drawing in display-list commands `beginLayer` / `endLayer` (format 8); a layer inside a layered
  block adds nothing (the outer one wins). Layers are never nested in a display list.
- The writer marks the content `/OC /OCprint BDC ... EMC` (or `/OCscreen`), lists the groups in the
  page resources' `/Properties`, and writes `/OCProperties`: the print group is off in the default
  view, each group's `/Usage` says print and view states, and `/AS` applies them for the View and
  Print events.
- PDF/A (ISO 19005-2, 6.9) and PDF/UA (ISO 14289-1, 7.10) forbid `/AS`, so a template with layers is
  refused for them with `render.layers_conformance` before any byte (and by the writer).
- The studio shows every block (it is an editor); Properties has Show: Always, Only when printed,
  Only on screen.

## Consequences

- Viewers without optional content support show both layers; Acrobat, pdf.js and Poppler follow
  them.
- Links and form fields inside a layer still work on screen (annotations are not in the group).
- A later option for PDF/A and PDF/UA: print-only content as an annotation with the NoView flag.
