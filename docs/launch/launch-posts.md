# Launch post drafts (not posted)

Drafts for review. Numbers come from `docs/benchmarks/browser-comparison.md`; re-run before posting.

## Short post (social)

@pageloom/print 1.0: HTML to PDF without a browser. Its own layout engine in TypeScript, print CSS
(`@page`, running headers, footnotes, cross-references), tagged PDF and PDF/A, the same bytes for the same
input. A quarter of Chromium's memory on our test documents. AGPL or commercial. <link>

## Announcement (blog / Show HN)

**Title:** Show HN: HTML to PDF without a browser

We built @pageloom/print because running a headless browser just to make invoices felt wrong: a large
download, a sandbox to fight in containers, and processes that hold close to a gigabyte each.

It lays out HTML and print CSS with its own engine (TypeScript, HarfBuzz for shaping) and writes PDFs
directly. What you get:

- Print CSS that browsers only partly do: margin boxes, running headers and strings, "see page 4" with
  `target-counter()`, leaders, footnotes, bleed and crop marks.
- Tagged PDF by default, PDF/A-2b and 3b checked with veraPDF, passwords, signatures, CMYK output.
- Deterministic output: same input, same bytes.
- Untrusted HTML is safe to print: no scripts, no network unless you pass a `fetch`.
- Every unsupported feature comes back as a warning.
- Drop-in mapping for Puppeteer `page.pdf()` options and wkhtmltopdf flags.

Honest numbers on our 9-document corpus: a warm Chromium is faster per page (253 ms against 811 ms for all
nine), Pageloom starts faster cold (4.4 s against 6.1 s) and peaks at 256 MB against 928 MB. The benchmark
script is in the repo.

It does not run JavaScript, so it is not for pages that need it to render.

Licence: AGPL-3.0, with a commercial licence for closed-source use. <links: repo, docs, playground>
