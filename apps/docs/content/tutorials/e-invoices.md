# Tutorial: e-invoices

Factur-X, ZUGFeRD 2 and XRechnung invoices are PDF/A-3 files with the invoice's structured data
attached as CII XML. Pageloom makes them from your template and your XML in one call.

## 1. Make the XML

Produce the invoice's Cross Industry Invoice (CII) XML with your accounting system or an
e-invoicing library. Its guideline ID says the profile (MINIMUM, BASIC WL, BASIC, EN 16931,
EXTENDED or XRECHNUNG).

## 2. Generate

```ts
const pdf = await pageloom.templates.generate(templateId, {
  environment: 'production',
  data: invoiceData,              // what the page shows
  pdf: {
    invoice: { xml: ciiXml },     // attached as factur-x.xml (xrechnung.xml for XRechnung)
    title: 'Invoice A-001',
  },
});
```

The file is PDF/A-3b with the Factur-X metadata, and the profile is read from the XML unless you pass
`profile`. Keep the page and the XML in agreement: the PDF is what people read, the XML is what
machines read.

## 3. Check it

Validate a few invoices with a Factur-X or XRechnung validator, such as Mustang or the KoSIT
validator, before you send them to customers. Pageloom's own tests check the output with veraPDF
(PDF/A-3b) and Mustang.

## Archive

Turn on the workspace archive and pass `pdf.archiveReference` (such as the invoice number) to keep
each invoice exactly as it was sent, for as many days as your workspace setting says.
