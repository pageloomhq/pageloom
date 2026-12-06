# Pageloom — Feature ideas backlog

Twenty-five features that are not yet in the product design, grouped by what they do for customers. Phases refer to `docs/design/build-plan.md`; effort is a rough single-developer guess (S under a week, M a few weeks, L a month or more); priority is a starting suggestion to revisit as customers ask for things.

Live, editable version: https://claude.ai/artifact/S1D9UZGosB1szzCfbznFFL

## Top picks

These five give the most value for the least work, and fit the customers we are designing for: invoicing companies, banks, schools and resume builders.

| # | Feature | What it does | For whom | Phase | Effort | Priority |
| --- | --- | --- | --- | --- | --- | --- |
| 1 | Verification QR codes | A QR code on each certificate, mark sheet or bank letter links to our page confirming the document is genuine and unchanged | Schools, universities, banks, HR | 3 | M | High |
| 2 | Local invoicing compliance | Payment QR codes for each country's scheme (SEPA EPC QR, Swiss QR-bill, Pix, UPI and others), e-invoice formats (Peppol UBL, Factur-X/ZUGFeRD and national systems), and amount in words in many languages and numbering systems, added as country packs | Businesses in every market | 2 to 3 | S | High |
| 3 | Delivery built in | After generating, email the PDF, send it on WhatsApp, or save it to Google Drive, S3 or Dropbox; Zapier, Make and n8n integrations | Small businesses, no-code users | 3 to 5 | M | High |
| 4 | Reusable components | A shared header, footer, signature block or terms section defined once and used in every template | Companies with many templates | 2 and 4 | M | High |
| 5 | Combine documents | One call returns a cover page, invoice, terms and an uploaded brochure as a single PDF | Invoicing, insurance, real estate | 3 | S to M | High |

## More document power

| # | Feature | What it does | For whom | Phase | Effort | Priority |
| --- | --- | --- | --- | --- | --- | --- |
| 6 | Charts from data | Bar, line and pie charts drawn as vectors from arrays in the payload | Reports, bank statements, analytics | 5 | M | Medium |
| 7 | Stamps and watermarks | "PAID", "DRAFT", "COPY" or "CONFIDENTIAL" overlays switched on by data | Invoicing, legal, internal documents | 2 | S | Medium |
| 8 | One template, many languages | Fixed template text translated per locale, chosen by a locale field in the payload | Multinational and multilingual customers | 3 | M | Medium |
| 9 | Fillable PDF output | Generated PDFs with form fields the recipient can type into later | Government, HR, onboarding | 5 | M | Medium |
| 10 | PNG and image output | PNG or JPEG of any page for previews, thumbnails and emails | All customers, marketplaces | 3 | S | Medium |
| 11 | Word export | Download a generated document as an editable Word file | Legal, HR, resume users | After launch | L | Low |
| 12 | Print-ready output | CMYK colours, bleed and crop marks for professional printing | Labels, cards, brochures, printers | After launch | L | Low |

## Data in, documents out

| # | Feature | What it does | For whom | Phase | Effort | Priority |
| --- | --- | --- | --- | --- | --- | --- |
| 13 | Data connectors | Pull rows from Google Sheets, Airtable, a REST endpoint or a database instead of sending JSON | No-code users, small businesses | After launch | M | Medium |
| 14 | Scheduled generation | Create and send documents on a schedule, such as monthly statements for every row in a sheet | Banks, utilities, subscription businesses | 5 | M | Medium |
| 15 | Public form links | A shareable link where anyone fills a form and receives a PDF, with no account needed | Quotes, registrations, certificates | 4 | S to M | Medium |

## For enterprises and banks

| # | Feature | What it does | For whom | Phase | Effort | Priority |
| --- | --- | --- | --- | --- | --- | --- |
| 16 | Approval workflow | Draft, review, approve and publish steps with named approvers for regulated templates | Banks, insurers, government | 5 | M | Medium |
| 17 | Visual template diff | Side-by-side view of exactly what changed between two template versions | Enterprise reviewers, auditors | 5 | M | Medium |
| 18 | Document archive | Optional storage of generated PDFs with search and retention rules | Banks, regulated industries | 5 | M | Medium |
| 19 | E-signature workflow | Send a generated contract for signing and track its status | Legal, HR, sales | After launch | L | Low |

## For developers

| # | Feature | What it does | For whom | Phase | Effort | Priority |
| --- | --- | --- | --- | --- | --- | --- |
| 20 | Templates as code | Keep templates in Git with a CLI to preview, test and publish, plus a GitHub Action that runs golden tests | Engineering teams | 3 to 4 | M | Medium |
| 21 | Local preview server | A dev command that re-renders a template live while its JSON is edited | Developers | 3 | S | Medium |
| 22 | More SDKs | Python, PHP, Java and .NET clients generated from the OpenAPI spec; Java matters for banks | Developers in other languages | 5 | M | Medium |

## Extra revenue streams

| # | Feature | What it does | For whom | Phase | Effort | Priority |
| --- | --- | --- | --- | --- | --- | --- |
| 23 | PDF utilities API | Merge, split, compress, rotate, watermark, password-protect, and convert HTML to PDF | Developers, existing customers | After Phase 3 | M | Medium |
| 24 | Data extraction | Read data out of incoming PDFs such as supplier invoices, using our parser and AI | Accounting, procurement | After launch | L | Low |
| 25 | Template marketplace | Designers sell or share templates; we take a share of sales | Designers, small businesses | After launch | L | Low |

## Suggested order

- **Phases 2 to 3:** local invoicing compliance (2), stamps and watermarks (7), verification QR codes (1), combine documents (5), PNG output (10), local preview server (21).
- **Phases 3 to 4:** delivery (3), reusable components (4), multiple languages (8), templates as code (20), public form links (15).
- **Phase 5:** charts (6), fillable PDFs (9), scheduled generation (14), approval workflow (16), visual diff (17), archive (18), more SDKs (22).
- **After launch, driven by demand:** PDF utilities (23), data connectors (13), Word export (11), print-ready output (12), e-signatures (19), data extraction (24), marketplace (25).

These were the original ideas; many have since moved into the v2 design and build plan: stamps and watermarks, reusable components, verification QR codes, combine documents, PNG output, local preview server, local invoicing packs, delivery, multi-language templates, charts, fillable PDFs, scheduled generation, approvals, visual diff, archive and more SDKs. A remaining item is built only after it is moved into the design.

## Added from the feature review (all designed to be buildable later; see `docs/design/extensions.md`)

| # | Feature | Category | When |
|---|---|---|---|
| 26 | Pen tool, Bézier editing, boolean operations, SVG import as editable shapes | Editor and object tools | After launch, with caution |
| 27 | Effects: blurred shadows, glow, blur on objects and images | Object tool + effects policy | After launch, with caution |
| 28 | Gradient borders | Stroke paint | After launch |
| 29 | Clipboard history | Editor tool | After launch |
| 30 | Facing-pages (spread) view | Editor tool | After launch |
| 31 | Background removal | Document tool on assets | After launch, with caution |
| 32 | Image filter presets and saved adjustment presets | Object tool | After launch |
| 33 | Pageloom PDF tools for existing PDFs: links, bookmarks, attachments, metadata, layers, redaction, font inspection and replacement, accessibility tags, comparison | Separate product on the PDF package | After launch |
| 34 | Import PowerPoint (.pptx) and PDF as editable templates | Import | Phase 5 or after launch |
| 35 | Growth pages: llms.txt, comparison and use-case pages, template gallery, one-line installers | Marketing | Launch |
