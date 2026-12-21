// The home page (adr/0211). Claims here are things the product does today; keep them checkable.
import type { SitePage } from './layout';

const FEATURES: [string, string][] = [
  [
    'No browser to run',
    'Our own layout engine shapes text with HarfBuzz and writes the PDF itself. No Chromium to install, patch or keep alive.',
  ],
  [
    'Same input, same bytes',
    'No clock, no randomness: a template version and its data always give an identical file, so PDFs are easy to test and archive.',
  ],
  [
    'A studio for the people who own the words',
    'Edit documents like a word processor, place items on a design canvas, and preview every page as it will print.',
  ],
  [
    'Data that is checked first',
    'Each template has a data schema. Bad data is refused with every problem listed, and refused requests are never billed.',
  ],
  [
    'Versions and environments',
    'Publish numbered versions, deploy to staging and production, compare changed pages before you publish, and roll back.',
  ],
  [
    'Bulk, schedules and delivery',
    'Thousands of PDFs from a spreadsheet, on a schedule, sent to email lists or your own storage bucket.',
  ],
  [
    'Accessible and archival',
    'Tagged PDFs, PDF/UA-1 and PDF/A, with alternative text and reading order. E-invoices as Factur-X, ZUGFeRD and XRechnung.',
  ],
  [
    'Every script, formulas included',
    'Arabic, Hebrew and Indian scripts, right-to-left layouts, LaTeX formulas and chemistry, in the studio and the PDF.',
  ],
  [
    'Yours to host',
    'Run the same engine in your own cloud with Docker Compose or Helm, or print HTML in-process with the open package.',
  ],
];

const CODE = `const pdf = await pageloom.templates.generate('invoice', {
  environment: 'production',
  data: { number: 'A-001', customer: { name: 'Ana Lima' }, items },
});
await writeFile('invoice-A-001.pdf', pdf.bytes);`;

export function homePage(): SitePage {
  return {
    path: '',
    title: 'Pageloom · PDFs from templates and data, without a browser',
    description:
      'Design document templates in a studio or as HTML, send JSON, get the same PDF every time. Invoices, statements, certificates and reports at any volume.',
    body: `<section class="hero"><div class="inner">
<h1>PDFs from templates and data, without a browser.</h1>
<p class="lead">Design invoices, statements, certificates and reports in a studio or as HTML. Send JSON from your code. Get the same PDF every time, from one call or a hundred thousand.</p>
<p class="actions"><a class="button" href="/docs/start/getting-started">Make your first PDF</a> <a class="button ghost" href="/templates">Browse templates</a></p>
<pre class="code" aria-label="Example"><code>${CODE.replaceAll('<', '&lt;')}</code></pre>
</div></section>
<section class="features"><div class="inner"><h2>What you get</h2><ul class="grid">${FEATURES.map(
      ([t, d]) => `<li><h3>${t}</h3><p>${d}</p></li>`,
    ).join('')}</ul></div></section>
<section class="steps"><div class="inner"><h2>How it works</h2><ol>
<li><h3>Design</h3><p>Start from a template, or bring HTML and CSS. Describe the data the document needs.</p></li>
<li><h3>Publish</h3><p>Check every sample data set, see which pages changed, then deploy a version.</p></li>
<li><h3>Generate</h3><p>Call the API, start a bulk job, share a form link, or let Zapier, Make or n8n do it.</p></li>
</ol></div></section>
<section class="cta"><div class="inner"><h2>Start free</h2><p>Test keys are free and every page they make is marked TEST. Pay per page only when you go live.</p><p class="actions"><a class="button" href="/pricing">See pricing</a></p></div></section>`,
  };
}
