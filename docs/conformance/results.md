# Conformance results

Made by `bun run conformance` (adr/0125). Every document of the corpus is printed with `printHtml` and the
bundled fonts; "warnings" are what the printer reports it left out or changed. Same bytes: two runs gave
identical files. PDF/A-2b and PDF/UA-1: the same document printed with `output.pdfA: "2b"` and, where tagged,
`output.pdfUA: "1"` (with a title and the language `en` unless it names its own), checked with veraPDF.

17 of 17 documents print, with the same bytes each time.

## HTML documents and images

| Document | Pages | Same bytes | PDF/A-2b | PDF/UA-1 | Warnings |
|---|---|---|---|---|---|
| certificate.html | 1 | yes | pass | pass | html.unsupported: attribute lang is not supported. |
| handbook.html | 2 | yes | pass | pass | html.unsupported: attribute lang is not supported. |
| invoice.html | 1 | yes | pass | pass | html.unsupported: attribute lang is not supported.<br>html.unsupported: table footer on every page (shown once, at the end) is not supported. |
| letter.html | 1 | yes | pass | pass | html.unsupported: attribute lang is not supported. |
| notice.html | 1 | yes | pass | pass | html.unsupported: attribute lang is not supported. |
| plans.html | 1 | yes | pass | pass | html.unsupported: attribute lang is not supported. |
| report.html | 2 | yes | pass | pass | html.unsupported: attribute lang is not supported.<br>html.unsupported: value font-family: monospace is not supported. |
| statement.html | 3 | yes | pass | pass | html.unsupported: attribute lang is not supported. |
| ticket.html | 1 | yes | pass | pass | html.unsupported: attribute lang is not supported. |

## Paged.js print CSS

| Document | Pages | Same bytes | PDF/A-2b | PDF/UA-1 | Warnings |
|---|---|---|---|---|---|
| minutes.html | 1 | yes | pass | pass | html.unsupported: attribute lang is not supported.<br>html.unsupported: cell padding under 4pt is not supported. |
| css-v2.html | 4 | yes | pass | pass | html.unsupported: attribute lang is not supported. |

## MathML and LaTeX

| Document | Pages | Same bytes | PDF/A-2b | PDF/UA-1 | Warnings |
|---|---|---|---|---|---|
| math.html | 1 | yes | pass | pass | html.unsupported: attribute lang is not supported. |
| mathml.html | 1 | yes | pass | pass | html.unsupported: attribute lang is not supported. |

## Fonts and scripts

| Document | Pages | Same bytes | PDF/A-2b | PDF/UA-1 | Warnings |
|---|---|---|---|---|---|
| emoji.html | 1 | yes | pass | pass | html.unsupported: attribute lang is not supported.<br>resource.face_substituted: Another weight or style of a font is used. "fallback:TwemojiMozilla-Regular.ttf" is 400 normal where 700 normal is asked for. |
| 24 scripts | 1 | yes | pass | pass | none |

## Puppeteer page.pdf() options

| Document | Pages | Same bytes | PDF/A-2b | PDF/UA-1 | Warnings |
|---|---|---|---|---|---|
| puppeteer-receipt.html #1 | 1 | yes | pass | pass | html.unsupported: attribute lang is not supported.<br>html.unsupported: table footer on every page (shown once, at the end) is not supported.<br>html.unsupported: header: property width (outside a row or table) is not supported.<br>html.unsupported: footer: property width (outside a row or table) is not supported.<br>print.missing_value: {{title}} has no value; it is left empty. |
| puppeteer-receipt.html #2 | 1 | yes | pass | pass | print.not_supported: pageRanges is not supported yet; every page prints.<br>print.not_supported: scale is not supported; the scale is 1.<br>html.unsupported: attribute lang is not supported.<br>html.unsupported: table footer on every page (shown once, at the end) is not supported. |

