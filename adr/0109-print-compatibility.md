# 0109. Puppeteer and wkhtmltopdf compatibility

- Status: accepted
- Date: 2026-12-16

## Context

PR.10a: the spec's section 14 asks for `fromPuppeteerOptions` and a wkhtmltopdf flag mapping, so existing
calls move over with few changes.

## Decision

- `src/compat/puppeteer.ts`: `fromPuppeteerOptions(pdfOptions) → { options, warnings }`, pure. Puppeteer's
  defaults are kept where ours differ: Letter paper and zero margins when not given, headers and footers
  only with `displayHeaderFooter` (Puppeteer's default date/title header and URL/page footer when a template
  is missing, none for an empty one). Numbers are CSS pixels. `preferCSSPageSize` leaves size and margins to
  `@page`. `scale`, `pageRanges`, `printBackground: false` and unknown keys warn `print.not_supported`.
- `src/compat/wkhtmltopdf.ts`: `fromWkhtmltopdfArgs(args) → { options, input, output, headerHtml,
  footerHtml, warnings }`, pure; files are named and the CLI reads them. Margins are millimetres by default,
  10 mm when not given. Text headers and footers become a three-cell flex row, `[page]`, `[topage]`,
  `[title]`, `[date]` and `[section]` becoming placeholders and the rest escaped text. No RegExp on the
  arguments.
- CLI: `--puppeteer-options file.json` (under `--options` and the flags) and the subcommand
  `pageloom-print wkhtmltopdf [flags] in.html out.pdf`. Mapping warnings print before the print's.
- `MIGRATING.md` in the package lists what changes.

## Consequences

- Headers from wkhtmltopdf that fill numbers with JavaScript print empty spans; the guide says what to use.
- Puppeteer's default header and footer are close in content, not in pixels.
