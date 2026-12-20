# 0175. E-invoices: Factur-X, ZUGFeRD 2 and XRechnung in PDF/A-3

- Status: accepted
- Date: 2026-12-20

## Context

Build item 5.7 starts with PDF/A-3 attachments for Factur-X and ZUGFeRD. The writer already made
PDF/A-3b files with attachments and `AFRelationship` (adr/0052, adr/0123). A hybrid e-invoice also
needs the invoice's XML under a fixed name and the Factur-X XMP schema, described for PDF/A.
Making the XML from template data (an EN 16931 data model, code lists, rounding rules) is a product
of its own; most customers who need e-invoices already have the XML from their accounting system.

## Decision

- **The XML is the caller's.** We attach it and mark the file; we do not build or fully validate it.
  We check only that it is CII (`CrossIndustryInvoice`) and read its profile from the guideline ID
  (BT-24) without parsing the XML (`invoiceLevelOf`).
- **Profiles:** MINIMUM, BASIC WL, BASIC, EN 16931, EXTENDED, XRECHNUNG (the Factur-X 1.0 /
  ZUGFeRD 2 names). Given and read profiles must agree; with none given, the XML's is used, and XML
  that names none needs one.
- **Writer `invoice: InvoiceLevel`.** Needs PDF/A-3b and an attachment named `factur-x.xml`
  (`xrechnung.xml` for XRECHNUNG), `text/xml`, related as Alternative, Data or Source. Writes the `fx`
  XMP (DocumentType INVOICE, DocumentFileName, Version 1.0, ConformanceLevel) and its PDF/A extension
  schema; all extension schemas (with PDF/UA's) are now described in one place.
  `invoiceAttachment(xml, level)` makes the attachment: Data for MINIMUM and BASIC WL, Alternative for
  the rest.
- **Print:** `output.invoice: { xml, profile? }`; sets PDF/A-3b (2b is refused); an attachment of the
  same name is refused.
- **API:** `pdf.invoice: { xml, profile? }` on generate and jobs (one XML per request or job), up to
  2 MB; bad XML, a disagreeing profile or PDF/A-2b is 422 `OUTPUT_INVALID`, never billed.
- **Checked** with veraPDF (PDF/A-3b) and the Mustang validator 2.26.0 (Factur-X) on a MINIMUM
  invoice, through `@pageloom/print` and through the API's worker path. Neither tool is a dependency.

## Consequences

- Bulk jobs attach the same XML to every record; per-record XML from the data (`xmlFrom`) is a
  follow-up.
- Building CII XML from template data, UBL XRechnung and ZUGFeRD 1 (`ZUGFeRD-invoice.xml`) are not
  supported.
