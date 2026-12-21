# Word export

Make an editable Word file (.docx) from a published template and your data, for documents people
change by hand after they are made, such as contracts and letters.

```bash
curl -X POST "$API/v1/workspaces/$WS/templates/$TEMPLATE/docx" \
  -H "authorization: Bearer $KEY" -H 'content-type: application/json' \
  -d '{"environment": "production", "data": {"customer": {"name": "Asha"}}, "fileName": "contract"}' \
  -o contract.docx
```

The body is the one you send to generate a PDF, without `pdf`: `version` or `environment`, `data`,
`fileName`, `language` and `redact` all work. In the studio, open a template's fill page and press
**Word file**.

## What you get

- Text flows as Word text, in the template's styles, which become Word styles. Headings are Word
  headings, so the navigation pane and a table of contents work.
- Tables stay tables, also those filled from data, with the header row repeated on each page.
- Headers and footers use Word's own page numbers.
- Pictures (PNG and JPEG), links, page breaks and page sizes are kept.

Word lays the text out itself, so lines and pages can break in other places than in the PDF.

## What is different

The `x-pageloom-warnings` header lists what Word shows differently or leaves out: formulas are
written as their LaTeX, form fields as lines to fill in, and a canvas as its blocks in order. QR
codes, barcodes, charts and shapes are left out for now.

## Billing

One credit per page of the PDF the same data makes, charged only when the file is made. With an
`Idempotency-Key` a retry is free. A test key is free for files of up to 3 pages.
