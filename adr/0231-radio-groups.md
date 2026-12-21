# 0231. Radio buttons in forms

- Status: accepted
- Date: 2026-12-21

## Context

Fillable fields (adr/0176) had text, multiline, check box, choice and signature kinds. Radio groups
were the gap: the pdfme converter already made `kind: 'radio'` blocks, which no plugin drew.

## Decision

- Model: `formField` with `kind: 'radio'` and `options` (each once). Two or more options are a group
  drawn as one block: a circle per choice with its label beside it, one under the other. One option
  is a lone button (a square, no label): buttons of the same field on a page are one group, as the
  pdfme converter places them (each standing for its own name).
- The choice made is the data's text at the field's path; no match leaves every button off.
- Display list format 9: field kind `radio` and `option`, the place of the choice a button stands
  for in `options`. The plugin emits one `field` command per button.
- PDF writer: the radio buttons of a page with one name are one field (`/FT /Btn`, radio and
  no-toggle-to-off flags, `/Opt` with the choices, `/V` the chosen place, `/Kids`), each button a
  widget with states `/<place>` (a filled dot) and `/Off`. Each widget is its own Form element, whose
  `/Alt` is the group's label and its choice ("Size: Large"), so screen readers name each button.
  veraPDF passes PDF/UA-1 and PDF/A-2b on a form with a group, a text field and a check box.
- Studio: field Kind has "Radio buttons", with the choices editor of the choice field.

## Consequences

- A group stays on one page (the block is atomic). Groups across pages are separate fields.
- Importing radio buttons from fillable PDFs is still left out, as check boxes are.
