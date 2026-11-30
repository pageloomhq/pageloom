# Overview, users and principles

**Name:** Pageloom, a loom that weaves templates, data, fonts, formulas and images into finished pages. Packages are published under the npm scope `@pageloom` (for example `@pageloom/sdk`, `@pageloom/engine`, `@pageloom/designer`); the GitHub organization is `pageloomhq`.

Pageloom turns data into pixel-perfect PDFs. Users design templates visually, in a **document mode** that flows like a word processor or a **design mode** that places items freely, or write them in HTML; developers send JSON and get PDFs back through an API. One engine, written by us and running on WebAssembly in the browser and on the server, renders everything, so the editor preview and the final PDF are always identical. Global from day one; sold as a cloud API, self-hosted software and an embeddable engine.

The core idea: **the studio produces a template as JSON, and the engine turns that template plus data JSON into a PDF.**

## Top features

| # | Feature | What it gives customers |
|---|---|---|
| 1 | Two editing modes, one format | Document mode for invoices, letters, contracts, reports; design mode for certificates, labels, tickets; mixed in one template |
| 2 | Auto layout | Stacks, rows, grids and flowing columns that grow with data |
| 3 | Any data shape | Values, lists, tables, nested groups, images, formulas, rich text from JSON, with filters, sorting, grouping, totals |
| 4 | Every language and script | Correct shaping for Latin, Indic, Arabic, Hebrew, Thai, CJK and emoji, with font fallback |
| 5 | Preview equals PDF | One WebAssembly layout core and one display list draw both |
| 6 | Native HTML to PDF | HTML and CSS for documents rendered without a browser |
| 7 | HTML import | Existing HTML becomes an editable template with a fidelity report |
| 8 | Math and chemistry | WIRIS-style formula editor; LaTeX and MathML |
| 9 | Validation that saves money | Rules on every field and cell, checked before rendering; broken payloads never billed |
| 10 | AI template assistant | Create from a description or sample, edit by chat, map data; scoped to Pageloom |
| 11 | Enterprise-ready | Hash-chained audit log, roles, SSO, data residency, PDF/A, signatures, accessible PDFs |
| 12 | Three ways to buy | Cloud API, offline-capable self-hosted licences, embeddable packages |

## Users

| Person | Needs |
|---|---|
| Template designer | Starters, both modes, data fields as chips, live sample data, no technical knowledge |
| Developer | Stable API, typed SDKs, data schema per template, exact validation errors, webhooks |
| Business user | A simple form to fill a template, then download or email |
| Workspace admin | Members, roles, API keys, usage, billing, audit log, SSO |
| Partner | Embeddable editor and engine, white-label theming |
| Enterprise and bank | Self-hosting, data residency, PDF/A, signatures, long audit retention, SLA |

Use cases: invoices, quotes, receipts; statements; certificates, IDs, tickets; exam papers and worksheets; resumes; contracts; labels; reports; filling existing PDF forms; bulk generation.

## Principles (earlier wins on conflict)

1. One engine, one truth: no approximate preview, ever.
2. Content flows by default; free positioning is a deliberate choice.
3. Global by default; regional rules ship as packs.
4. Never a blank page: starters, AI, imports.
5. Plain language first; technical detail behind Advanced.
6. Data always visible: real sample data while editing.
7. Safe to experiment: undo, autosave, versions, published version never changes while drafting.
8. Fast feels correct: edits within one frame (16 ms); a page in well under 100 ms.
9. No surprise costs: invalid or rejected requests never billed.
10. Light and portable: no browser engine in production.

## Document mode and design mode

| | Document mode | Design mode |
|---|---|---|
| Feels like | Google Docs or Word | Canva or Figma |
| Best for | Invoices, letters, contracts, reports, resumes, exam papers | Certificates, labels, badges, tickets, posters |
| Content | Flows down and onto new pages | Placed freely at exact positions |
| In the model | Section body of paragraphs, tables, stacks, columns | A `canvas` block of positioned items |

Both save the same format and can be mixed (a designed header above a flowing body).
