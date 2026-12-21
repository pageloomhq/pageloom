# 0228. The template asks for PDF/UA

- Status: accepted
- Date: 2026-12-21

## Context

Accessible PDF/UA-1 output (adr/0174) was a request option: `pdf.pdfUA` on the API, `output.pdfUA` in
@pageloom/print. A template built for accessibility had no way to say so, so forms, bulk jobs and
schedules (which take no PDF options) never made accessible files, and the studio had no switch.

## Decision

- Model: the template takes `title` (the title a PDF reader shows) and `pdfUA: '1'`. Core command
  `setPdfOutput({title, pdfUA})`; an accessible template always keeps a title. Lint warns
  (`lint.accessible_pdf`) when it has neither `language` nor `languageFrom`.
- Engine (`writeDocument`): the template's switch and title are defaults. A request's own title wins;
  a request that asks for PDF/UA gets it whatever the template says; `tagged: false` leaves the
  template's switch out. The checks of adr/0174 (title, language, no print/screen layers) run as
  before, so a missing language is still refused before any byte (422 on the API, never billed).
- Every host that writes through the engine (API generate, jobs, schedules, form links, signing,
  print) follows the template without changes of its own.
- Studio: Page setup has a "PDF file" group: Title and "Accessible PDF (PDF/UA)", which stays off
  until there is a title, with a hint when the language is missing.

## Consequences

- Templates read by older engines ignore nothing harmful: the new fields are optional, and a
  template that sets them is validated by the schema like any other field.
- There is no "off" from a request for a template that asks for PDF/UA, short of `tagged: false`.
