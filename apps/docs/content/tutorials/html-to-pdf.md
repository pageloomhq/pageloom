# Tutorial: HTML to PDF

Already have HTML? Pageloom lays out HTML and CSS with its own engine, so there is no browser to
install, patch or keep alive. You can call the API, or run the print package in your own process.

## Over the API

```ts
const pdf = await pageloom.html.render({
  document: {
    html: `
      <h1>Receipt {{number}}</h1>
      <table>
        <thead><tr><th>Item</th><th>Price</th></tr></thead>
        <tbody>{{#each items}}<tr><td>{{name}}</td><td>{{price}}</td></tr>{{/each}}</tbody>
      </table>`,
    css: `
      @page { size: A5; margin: 15mm }
      h1 { font-size: 20pt; color: #1d4ed8 }
      th { text-align: left; border-bottom: 1pt solid #ccc }`,
    page: { size: 'A5' },
  },
  data: { number: 'R-17', items: [{ name: 'Coffee', price: '€ 3.20' }] },
});
console.log(pdf.warnings); // HTML and CSS the renderer skipped, with where they were
```

Long tables split across pages and repeat their header row. `warnings` tells you about anything that
was not supported, so nothing goes missing silently.

To reuse the same HTML, save it as a template (`kind: 'html'`) and publish it: then it gets versions,
environments and the data check like any other template. See [Getting started](/start/getting-started).

## In your own process

The `@pageloom/print` package does the same in Bun, Node, workers and browsers, with no network
calls:

```bash
npm install @pageloom/print
```

```ts
import { writeFile } from 'node:fs/promises';
import { printHtml } from '@pageloom/print/server';

const { pdf, pages, warnings } = await printHtml({
  html: '<h1>Hello</h1><p>From HTML, with no browser.</p>',
  page: { size: 'A4', margins: { top: '20mm', right: '18mm', bottom: '20mm', left: '18mm' } },
  footer: { html: 'Page <span class="pageNumber"></span> of <span class="totalPages"></span>' },
});
await writeFile('hello.pdf', pdf);
```

The [print package guide](/guides/print-package) covers headers and footers, fonts, images, formulas,
PDF/A, passwords and the command line.

## Moving from a headless browser

- Page size and margins come from `@page` rules or the `page` option, as in a browser.
- Web fonts are loaded from your font files, not from the network; upload them once.
- Scripts never run. Build the final HTML first, or use `{{placeholders}}` and data.
- Compare a few pages side by side and read the warnings: they list what to change.
