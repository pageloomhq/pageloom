# 0146. Imports and PDF backgrounds

- Status: accepted
- Date: 2026-12-18

## Context

Build item 3.10: imports of HTML (N7), pdfme templates and fillable PDF forms, each passing the
schema and linter. pdfme templates and PDF forms sit on an existing PDF, which the model already
supports as a section's page background (`background.pdf: { assetId, page }`), and the engine draws
from a `pdfPage` resource. The converter for pdfme exists in `@pageloom/core` (`convertPdfme`).

## Decision

- **PDF assets:** `POST .../assets` (and `/import`) also take a PDF: kept as it is (asset kind
  `pdf`, `application/pdf`, width and height of page 1), after `parsePdf` reads every page; a file
  it cannot read is 422 `IMAGE_REJECTED` with `pdf_invalid`. The preparation stage hands the PDFs
  that backgrounds name to the render (`RenderRequest.pdfs`, also in pool threads and jobs);
  deleted ones still render, and a PDF in use cannot be deleted.
- **`POST /v1/workspaces/:w/templates/import`** `{ name, format, source, assetId }` creates a draft
  template and answers it with `report: { warnings, assets }`:
  - `pdfme`: `convertPdfme`; a base64 `basePdf` is stored as a PDF asset first (or `assetId` names
    one); embedded pictures are stored as image assets and their IDs replaced; one that cannot be
    used is a warning.
  - `html`: the HTML reader (as for HTML templates, adr/0145, without data); `{{path}}` placeholders
    become field runs with the text's marks; `{{#each}}`, `{{#if}}` and `{{else}}` stay as text with a
    warning (an HTML template keeps them working); pictures become image assets.
  - `pdf-form`: `formFields` (new in `@pageloom/pdf`: names, kinds, places, choices and font sizes of
    AcroForm fields; never values or scripts) turned into a pdfme template over the PDF and converted
    the same way. Text fields and choices are imported; check boxes and radio buttons wait for the
    form-field block's plugin, and signature and push-button fields are skipped, each with a warning.
  - A converted template without fonts gets the bundled Noto Sans.
- Editors and `templates` keys import; audited as `template.created` (and `asset.uploaded` for
  stored files). Failures are 422 `IMPORT_FAILED` with every problem.

## Consequences

- Repeated rows in HTML (`{{#each}}` over table rows) do not become bound tables yet.
- Bundles (spec section on template bundles) are not imported here.
