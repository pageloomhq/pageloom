// Template gallery pages from the starters in @pageloom/templates (adr/0165, adr/0211): an index and
// one page per layout with each style and its sample PDFs.
import { escapeHtml, slug } from '@pageloom/docs/markdown';
import type { Starter } from '@pageloom/templates';
import type { SitePage } from './layout';

export interface GalleryLayout {
  layout: string;
  name: string;
  description: string;
  category: string;
  page: string;
  starters: { id: string; style: string; samples: { set: string; pages: number }[] }[];
}

const SET_LABEL: Record<string, string> = {
  short: 'Sample',
  long: 'Long sample',
  rtl: 'Right to left',
};

/** Groups the starters by layout; `samples` names the sample PDFs the build makes for each. */
export function galleryLayouts(
  starters: readonly Starter[],
  samples: (s: Starter) => { set: string; pages: number }[],
): GalleryLayout[] {
  const out = new Map<string, GalleryLayout>();
  for (const s of starters) {
    let g = out.get(s.layout);
    if (!g) {
      const size = s.template.sections[0]?.page.size;
      g = {
        layout: s.layout,
        name: s.name,
        description: s.description,
        category: s.category,
        page: typeof size === 'string' ? size.replace('Receipt80', '80 mm receipt') : 'Custom size',
        starters: [],
      };
      out.set(s.layout, g);
    }
    g.starters.push({ id: s.id, style: s.style, samples: samples(s) });
  }
  return [...out.values()];
}

export function galleryIndex(layouts: GalleryLayout[]): SitePage {
  const categories = [...new Set(layouts.map((l) => l.category))];
  return {
    path: 'templates',
    title: 'Template gallery · Pageloom',
    description:
      'Free document templates: invoices, quotes, receipts, letters, certificates and packing slips, each in three styles. Start from one in the studio.',
    body: `<section class="page-head"><div class="inner"><h1>Template gallery</h1>
<p class="lead">Start from a template and make it yours in the studio. Every one comes in three styles, with sample data and a data schema, and passes the design check.</p></div></section>
<section><div class="inner">${categories
      .map(
        (c) =>
          `<h2 id="${slug(c)}">${escapeHtml(c)}</h2><ul class="cards">${layouts
            .filter((l) => l.category === c)
            .map(
              (l) =>
                `<li><a href="/templates/${l.layout}"><h3>${escapeHtml(l.name)}</h3><p>${escapeHtml(l.description)}</p><p class="meta">${escapeHtml(l.page)} · ${l.starters.length} styles</p></a></li>`,
            )
            .join('')}</ul>`,
      )
      .join('')}</div></section>`,
  };
}

export function galleryPage(l: GalleryLayout): SitePage {
  return {
    path: `templates/${l.layout}`,
    title: `${l.name} template · Pageloom`,
    description: `${l.description} A free ${l.name.toLowerCase()} template in three styles, ready to fill with your data.`,
    body: `<section class="page-head"><div class="inner"><p class="crumb"><a href="/templates">Templates</a> / ${escapeHtml(l.category)}</p><h1>${escapeHtml(l.name)} template</h1>
<p class="lead">${escapeHtml(l.description)}</p><p class="meta">${escapeHtml(l.page)}</p></div></section>
<section><div class="inner"><ul class="cards">${l.starters
      .map(
        (s) =>
          `<li><h2>${escapeHtml(s.style)}</h2><ul class="samples">${s.samples
            .map(
              (x) =>
                `<li><a href="/templates/samples/${s.id}-${x.set}.pdf">${SET_LABEL[x.set] ?? escapeHtml(x.set)} (PDF, ${x.pages} ${x.pages === 1 ? 'page' : 'pages'})</a></li>`,
            )
            .join(
              '',
            )}</ul><p><a class="button small" href="/docs/tutorials/first-template">Use in the studio</a></p></li>`,
      )
      .join('')}</ul>
<h2>Make it yours</h2><p>Open the studio, choose <strong>New template</strong> and pick this one. Change the text, the colours and the fonts, add your logo, and describe the data you will send. Then make PDFs from the API, a spreadsheet or a form link. <a href="/docs/tutorials/first-template">Follow the tutorial</a>.</p>
</div></section>`,
  };
}
