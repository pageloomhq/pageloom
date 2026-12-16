# Moving to @pageloom/print

## From Puppeteer or Playwright `page.pdf()`

```ts
import { createPrinter, fromPuppeteerOptions } from '@pageloom/print';

const { options, warnings } = fromPuppeteerOptions({
  format: 'A4',
  margin: { top: '25mm', bottom: '25mm' },
  displayHeaderFooter: true,
  headerTemplate: '<div style="font-size: 9px"><span class="title"></span></div>',
  footerTemplate: '<div style="font-size: 9px"><span class="pageNumber"></span> / <span class="totalPages"></span></div>',
});
const result = await printer.print({ ...options, html });
```

From the command line: `pageloom-print in.html --puppeteer-options pdf-options.json`.

What changes:

- **No browser and no JavaScript.** Scripts in the page never run. Render charts or other script-made
  content to SVG or an image first, or fill values with `data` templates.
- `format`, `width`, `height`, `margin`, `landscape`, `displayHeaderFooter`, `headerTemplate`,
  `footerTemplate`, `preferCSSPageSize`, `outline` and `tagged` map directly. As in Puppeteer, the paper is
  Letter and the margins are 0 unless given. Header and footer templates keep their `pageNumber`,
  `totalPages`, `title`, `date` and `url` classes.
- `scale`, `pageRanges` and `printBackground: false` warn and are left out; `path` and `timeout` mean
  nothing here.

## From wkhtmltopdf

```sh
pageloom-print wkhtmltopdf -s A4 -T 20 -B 20 --footer-center "Page [page] of [topage]" in.html out.pdf
```

`fromWkhtmltopdfArgs(args)` gives the same options to code.

What changes:

- `--page-size`, `--page-width`/`--page-height`, `--orientation`, `-T/-B/-L/-R` (millimetres unless a unit
  is given, 10 mm by default), `--header-html`/`--footer-html`, the left, centre and right header and
  footer texts with `[page]`, `[topage]`, `[title]`, `[date]` and `[section]`, their font size and spacing,
  `--title` and `--no-outline` map directly.
- Header and footer HTML files often fill page numbers with JavaScript reading the URL; use
  `<span class="pageNumber"></span>` and `<span class="totalPages"></span>` instead.
- `--javascript-delay`, `--zoom`, `--dpi`, `--grayscale`, cookies and the like warn and are left out.
