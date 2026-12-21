import { describe, expect, test } from 'bun:test';
import { type Block, type Run, validateTemplate } from '@pageloom/core';
import { HtmlError, htmlToTemplate, LIMITS } from './index';

const page = (body: string, head = '') =>
  `<!DOCTYPE html><html><head>${head}</head><body>${body}</body></html>`;
const blocks = (html: string): Block[] => htmlToTemplate(html).template.sections[0]?.body ?? [];
const first = (html: string) => blocks(html)[0] as Block & { runs: Run[]; paragraph?: object };
/** The first run's look: its paragraph's named style with the run's marks over it. */
const look = (html: string, at = 0) => {
  const { template } = htmlToTemplate(html);
  const block = template.sections[0]?.body[at] as Block & { runs: Run[]; style?: string };
  const run = block.runs[0] as { marks?: Record<string, unknown> };
  const { lineHeight: _, ...named } = (template.styles?.[block.style ?? ''] ?? {}) as Record<
    string,
    unknown
  >;
  return { color: '#000000', size: 12, ...named, ...run.marks };
};
const text = (runs: Run[]) => runs.map((r) => (r.r === 'text' ? r.text : `[${r.r}]`)).join('');

const code = (html: string) => {
  try {
    htmlToTemplate(html);
    return 'ok';
  } catch (error) {
    return error instanceof HtmlError ? error.code : String(error);
  }
};

describe('the invoice of the corpus', () => {
  test('converts to a valid template and names what it skipped', async () => {
    const html = await Bun.file(
      `${import.meta.dir}/../../../tests/corpus/html/invoice.html`,
    ).text();
    const { template, unsupported } = htmlToTemplate(html);
    expect(validateTemplate(template).ok).toBe(true);
    expect(unsupported).toEqual([
      'attribute lang',
      'table footer on every page (shown once, at the end)',
    ]);
    expect(template.sections[0]?.page).toEqual({
      size: { width: 595.28, height: 841.89 },
      margins: { top: 57.02, right: 51.35, bottom: 57.02, left: 51.35 },
    });
  });

  test('gives the same template every time', async () => {
    const html = await Bun.file(
      `${import.meta.dir}/../../../tests/corpus/html/invoice.html`,
    ).text();
    expect(JSON.stringify(htmlToTemplate(html))).toBe(JSON.stringify(htmlToTemplate(html)));
  });
});

describe('text', () => {
  test('collapses white space and trims the ends of a paragraph', () => {
    const p = first(page('<p>\n  Hello   <b> big </b>\n world  </p>'));
    expect(text(p.runs)).toBe('Hello big world');
    expect(p.runs[1]).toEqual({ r: 'text', text: 'big ', marks: { bold: true } });
  });

  test('keeps line breaks and preformatted lines', () => {
    expect(text(first(page('<p>one<br>two</p>')).runs)).toBe('one[break]two');
    expect(text(first(page('<pre>a  b\tc\nd</pre>')).runs)).toBe(
      'a\u00a0\u00a0b\u00a0\u00a0\u00a0\u00a0c[break]d',
    );
  });

  test('turns headings into heading blocks with their sizes', () => {
    const h = first(page('<h2>Title</h2>')) as Block & { level?: number; runs: Run[] };
    expect(h.t).toBe('heading');
    expect(h.level).toBe(2);
    expect(h.runs[0]).toEqual({ r: 'text', text: 'Title' });
    expect(look(page('<h2>Title</h2>'))).toMatchObject({ size: 18, bold: true });
  });

  test('applies text-transform and colours', () => {
    const html = page(
      '<p style="text-transform: uppercase; color: rgb(255, 0, 0)">Hi <b>x</b></p>',
    );
    expect(text(first(html).runs)).toBe('HI X');
    expect(look(html)).toMatchObject({ color: '#ff0000' });
    expect(first(html).runs[1]).toEqual({ r: 'text', text: 'X', marks: { bold: true } });
  });

  test('keeps safe links and drops script links', () => {
    const { template, unsupported } = htmlToTemplate(
      page('<p><a href="https://example.com">a</a> <a href="javascript:alert(1)">b</a></p>'),
    );
    const p = template.sections[0]?.body[0] as Block & { runs: Run[] };
    expect(p.runs[0]).toMatchObject({ marks: { link: 'https://example.com' } });
    expect(JSON.stringify(p.runs[2])).not.toContain('javascript');
    expect(unsupported).toContain('link scheme');
  });

  test('never renders scripts, and says so', () => {
    const result = htmlToTemplate(page('<p onclick="x()">a</p><script>document.write(1)</script>'));
    expect(JSON.stringify(result.template)).not.toContain('document');
    expect(result.unsupported).toEqual(['attribute on*', 'element script']);
  });
});

describe('the cascade', () => {
  const color = (body: string, css: string) => look(page(body, `<style>${css}</style>`)).color;

  test('a more specific selector wins, then the later rule', () => {
    expect(color('<p class="a" id="b">x</p>', '#b { color: red } .a { color: blue }')).toBe(
      '#ff0000',
    );
    expect(color('<p class="a">x</p>', '.a { color: red } .a { color: blue }')).toBe('#0000ff');
  });

  test('the style attribute beats rules, and important beats it', () => {
    expect(color('<p class="a" style="color: blue">x</p>', '.a { color: red }')).toBe('#0000ff');
    expect(color('<p class="a" style="color: blue">x</p>', '.a { color: red !important }')).toBe(
      '#ff0000',
    );
  });

  test('matches descendant and child combinators', () => {
    const css = 'div p { color: red } section > p { color: blue }';
    expect(color('<div><span><p>x</p></span></div>', css)).toBe('#ff0000');
    expect(color('<section><p>x</p></section>', css)).toBe('#0000ff');
    expect(color('<section><div><p>x</p></div></section>', css)).toBe('#ff0000');
  });

  test('skips selectors it cannot match and names them', () => {
    const result = htmlToTemplate(
      page(
        '<p>x</p>',
        '<style>p:hover { color: red } p::before { color: blue; content: "x" }</style>',
      ),
    );
    expect(result.unsupported).toEqual(['::before property color', 'selector :hover']);
  });

  test('matches siblings, attributes and structural pseudo-classes', () => {
    const css = (rule: string) => `${rule} { color: red }`;
    const list = '<ul><li>a</li><li class="x" data-k="one two">b</li><li>c</li><li>d</li></ul>';
    const reds = (rule: string) =>
      [0, 1, 2, 3].map(
        (i) => look(page(list, `<style>${css(rule)}</style>`), i).color === '#ff0000',
      );
    expect(reds('li:first-child')).toEqual([true, false, false, false]);
    expect(reds('li:last-child')).toEqual([false, false, false, true]);
    expect(reds('li:nth-child(odd)')).toEqual([true, false, true, false]);
    expect(reds('li:nth-child(2n+2)')).toEqual([false, true, false, true]);
    expect(reds('li:nth-last-child(2)')).toEqual([false, false, true, false]);
    expect(reds('li + li')).toEqual([false, true, true, true]);
    expect(reds('.x ~ li')).toEqual([false, false, true, true]);
    expect(reds('[data-k~="two"]')).toEqual([false, true, false, false]);
    expect(reds('li:not(.x)')).toEqual([true, false, true, true]);
  });

  test(':not counts the specificity of its argument', () => {
    expect(color('<p class="q">x</p>', 'p:not(#b) { color: red } p.q { color: blue }')).toBe(
      '#ff0000',
    );
  });

  test('reads custom properties, global keywords, font and hsl', () => {
    const css =
      ':root { --brand: hsl(210, 100%, 50%) } div { color: green } p { color: var(--brand) }' +
      ' p.i { color: inherit } p.u { color: unset } p.f { font: bold 15px/2 serif }';
    expect(color('<p>x</p>', css)).toBe('#0080ff');
    expect(color('<div><p class="i">x</p></div>', css)).toBe('#008000');
    expect(color('<div><p class="u">x</p></div>', css)).toBe('#008000');
    expect(color('<p>x</p>', 'p { color: var(--none) }')).toBe('#000000');
    expect(look(page('<p class="f">x</p>', `<style>${css}</style>`))).toMatchObject({
      size: 11.25,
      bold: true,
    });
  });

  test('stops selectors that take too long', () => {
    const deep = `${'<div>'.repeat(60)}${'<p>x</p>'.repeat(2000)}`;
    const css = `section ${'div '.repeat(14)}p { color: red }`;
    expect(code(page(deep, `<style>${css}</style>`))).toBe('html.too_complex');
  });

  test('uses print media rules and the page rule', () => {
    const css = '@page { size: A5 landscape; margin: 1in } @media print { p { color: red } }';
    const { template } = htmlToTemplate(page('<p>x</p>', `<style>${css}</style>`));
    expect(template.sections[0]?.page.size).toEqual({ width: 595.28, height: 419.53 });
    expect(template.sections[0]?.page.margins.top).toBe(78);
    expect(color('<p>x</p>', '@media screen { p { color: red } }')).toBe('#000000');
  });
});

describe('blocks', () => {
  test('collapses vertical margins between paragraphs', () => {
    const [a, b] = blocks(page('<p>a</p><p>b</p>')) as (Block & { paragraph?: object })[];
    expect(a?.paragraph).toMatchObject({ spaceBefore: 12, spaceAfter: 12 });
    expect(b?.paragraph).toMatchObject({ spaceAfter: 12 });
    expect(b?.paragraph).not.toHaveProperty('spaceBefore');
  });

  test('gives a box with padding, background and border its own stack', () => {
    const [box] = blocks(
      page(
        '<div style="padding: 10pt; background: #eeeeee; border: 1pt solid #000"><p>x</p></div>',
      ),
    );
    expect(box).toMatchObject({
      t: 'stack',
      padding: { top: 10, right: 10, bottom: 10, left: 10 },
      background: { kind: 'solid', color: '#eeeeee' },
      border: { top: { width: 1, paint: { kind: 'solid', color: '#000000' } } },
    });
  });

  test('turns a flex container into a row', () => {
    const [row] = blocks(
      page(
        '<div style="display: flex; gap: 6pt"><div style="width: 100pt">a</div><div>b</div></div>',
      ),
    );
    expect(row).toMatchObject({ t: 'row', gap: 6, widths: [100, 'auto'] });
  });

  test('sizes flex items by content, lets them grow, and packs them', () => {
    const widths = (css: string, items = '<div>a</div><div>b</div>') =>
      (blocks(page(`<div style="display: flex; ${css}">${items}</div>`))[0] as { widths?: unknown })
        .widths;
    expect(widths('', '<div style="flex: 1">a</div><div>b</div>')).toEqual(['fill', 'auto']);
    expect(widths('justify-content: space-between')).toEqual(['auto', 'fill', 'auto']);
    expect(widths('justify-content: flex-end')).toEqual(['fill', 'auto', 'auto']);
    expect(widths('justify-content: center')).toEqual(['fill', 'auto', 'auto', 'fill']);
    expect(
      validateTemplate(
        htmlToTemplate(page('<div style="display:flex;justify-content:center"><p>a</p></div>'))
          .template,
      ).ok,
    ).toBe(true);
  });

  test('sizes table columns by content, and a table with a width stretches its widest', () => {
    const columns = (attrs: string) =>
      (
        blocks(
          page(
            `<table ${attrs}><tr><td>a</td><td style="width: 50pt">b</td><td>long text</td></tr></table>`,
          ),
        )[0] as { columns: { width: unknown }[] }
      ).columns.map((c) => c.width);
    expect(columns('')).toEqual(['auto', 50, 'auto']);
    expect(columns('style="width: 100%"')).toEqual(['auto', 50, 'fill']);
  });

  test('turns lists into list paragraphs with levels', () => {
    const items = blocks(page('<ol start="3"><li>a<ul><li>b</li></ul></li><li>c</li></ol>'));
    expect(items.map((b) => (b as { paragraph?: { list?: object } }).paragraph?.list)).toEqual([
      { kind: 'number', level: 0, start: 3 },
      { kind: 'bullet', level: 1 },
      { kind: 'number', level: 0 },
    ]);
  });

  test('places table cells with their spans', () => {
    const [table] = blocks(
      page(
        '<table><thead><tr><th>a</th><th>b</th><th>c</th></tr></thead>' +
          '<tr><td rowspan="2">d</td><td colspan="2">e</td></tr><tr><td>f</td><td>g</td></tr></table>',
      ),
    ) as (Block & { rows: unknown[][]; headerRows: number; columns: unknown[] })[];
    expect(table?.headerRows).toBe(1);
    expect(table?.columns).toHaveLength(3);
    expect(table?.rows.map((row) => row.map((cell) => (cell === null ? null : 'cell')))).toEqual([
      ['cell', 'cell', 'cell'],
      ['cell', 'cell', null],
      [null, 'cell', 'cell'],
    ]);
  });

  test('every template it makes is valid', () => {
    const html = page(
      '<header><h1>T</h1></header><section><p>a <i>b</i></p><hr><table><tr><td></td></tr></table>' +
        '<div style="display:flex"></div><ul><li></li></ul></section>',
    );
    expect(validateTemplate(htmlToTemplate(html).template).ok).toBe(true);
  });
});

describe('hostile input', () => {
  test('refuses deep nesting fast', () => {
    const started = performance.now();
    expect(code(page('<div>'.repeat(100_000)))).toBe('html.too_deep');
    expect(performance.now() - started).toBeLessThan(5_000);
  });

  test('refuses input over the limits', () => {
    expect(code('x'.repeat(LIMITS.htmlChars + 1))).toBe('html.too_large');
    expect(code(page('', `<style>${'p{}'.repeat(LIMITS.cssChars)}</style>`))).toBe(
      'html.too_large',
    );
    expect(code(page('<b></b>'.repeat(LIMITS.elements + 1)))).toBe('html.too_large');
  });

  test('survives broken CSS and HTML', () => {
    expect(code(page('<p style="color: ;;; {{">x</p><table><td>y', '<style>p { color'))).toBe('ok');
  });
});

describe('images', () => {
  test('an image alone on its line is an image block, placed by the text alignment', () => {
    expect(blocks(page('<div><img src="asset:logo" alt="Logo"></div>'))[0]).toMatchObject({
      t: 'image',
      source: { kind: 'asset', assetId: 'logo' },
      align: { x: 'start', y: 'start' },
      alt: 'Logo',
    });
    expect(
      blocks(
        page('<div style="text-align: center"><img src="asset:a" style="width: 50%"></div>'),
      )[0],
    ).toMatchObject({ t: 'row', widths: ['fill', '50%', 'fill'] });
  });

  test('an image in text is an image run, which needs a height', () => {
    const { template, unsupported } = htmlToTemplate(
      page('<p>a <img src="asset:x" height="16"> b <img src="asset:y"></p>'),
    );
    const p = template.sections[0]?.body[0] as Block & { runs: Run[] };
    expect(p.runs[1]).toEqual({ r: 'image', source: { kind: 'asset', assetId: 'x' }, height: 12 });
    expect(unsupported).toEqual(['inline image without a height']);
  });

  test('other sources go through the resolver, or are reported', () => {
    const images = (src: string) => (src === 'https://example.com/a.png' ? 'a' : undefined);
    const html = page(
      '<p><img src="https://example.com/a.png"></p><p><img src="data:image/png;base64,AA"></p>',
    );
    const result = htmlToTemplate(html, { images });
    expect(result.template.sections[0]?.body).toHaveLength(1);
    expect(result.unsupported).toEqual(['image source data:']);
    expect(htmlToTemplate(html).unsupported).toEqual(['image source data:', 'image source https:']);
  });
});

describe('inline-block and positioning', () => {
  const section = (html: string) => {
    const { template, unsupported } = htmlToTemplate(html);
    expect(validateTemplate(template).ok).toBe(true);
    return { ...template.sections[0], unsupported } as Record<string, unknown> & {
      body: Block[];
      unsupported: string[];
    };
  };

  test('inline-block boxes side by side become a row, with a space between them', () => {
    const { body, unsupported } = section(
      page(
        '<div><div style="display:inline-block;width:100pt;padding:0 5pt">a</div>\n' +
          '<span style="display:inline-block">b</span></div>',
      ),
    );
    expect(body[0]).toMatchObject({ t: 'row', gap: 3.12, widths: [110, 'auto', 'fill'] });
    expect(unsupported).toEqual(['value vertical-align: baseline (inline-block, as top)']);
    const centred = section(
      page(
        '<div style="text-align:center"><span style="display:inline-block;vertical-align:top">a</span></div>',
      ),
    );
    expect(centred.body[0]).toMatchObject({ t: 'row', widths: ['fill', 'auto', 'fill'] });
    expect(centred.unsupported).toEqual([]);
  });

  test('an inline-block box in a line of text stays in the text', () => {
    const { body, unsupported } = section(
      page('<p>a <span style="display:inline-block">b</span> c</p>'),
    );
    expect(text((body[0] as Block & { runs: Run[] }).runs)).toBe('a b c');
    expect(unsupported).toEqual(['value display: inline-block (in a line of text)']);
  });

  test('absolute boxes stand on the first page, fixed boxes on every page', () => {
    const { body, overlay, underlay } = section(
      page(
        '<p>flow</p>' +
          '<div style="position:absolute;top:10pt;left:20pt;width:100pt;height:30pt">a</div>' +
          '<div style="position:fixed;bottom:0;right:0;height:20pt">b</div>' +
          '<div style="position:absolute;top:0;left:0;z-index:-1">c</div>',
        '<style>@page { size: A4; margin: 50pt }</style>',
      ),
    );
    expect(body).toHaveLength(1);
    expect(overlay).toMatchObject([
      { frame: { x: 70, y: 60, w: 100, h: 30 }, pages: 'first' },
      {
        frame: { x: 50, y: 771.89, w: 495.28, h: 20 },
        pages: 'all',
        block: { t: 'row', widths: ['fill', 'auto'] },
      },
    ]);
    expect(underlay).toMatchObject([
      {
        frame: { x: 50, y: 50, w: 495.28, h: 741.89 },
        block: { t: 'row', widths: ['auto', 'fill'] },
      },
    ]);
    // An empty box of a set size is a rectangle, its border inside the box.
    const frame = section(
      page(
        '<div style="position:absolute;top:0;left:0;right:0;height:100pt;border:2pt solid red;background:#eee"></div>',
        '<style>@page { margin: 10pt }</style>',
      ),
    );
    expect(frame.overlay).toMatchObject([
      {
        frame: { x: 11, y: 11, w: 573.28, h: 102 },
        block: { t: 'shape', kind: 'rect', fill: { color: '#eeeeee' }, stroke: { width: 2 } },
      },
    ]);
  });

  test('keeps boxes it cannot place in the flow, and says so', () => {
    const { body, overlay, unsupported } = section(
      page(
        '<div style="position:relative"><span style="position:absolute;top:0">a</span></div>' +
          '<div style="position:fixed;bottom:0">b</div>' +
          '<p style="position:relative;top:2pt">c</p>',
      ),
    );
    expect(overlay).toBeUndefined();
    expect(body).toHaveLength(3);
    expect(unsupported).toEqual([
      'position: absolute inside a positioned box (kept in the flow)',
      'position: fixed without top, or bottom and height (kept in the flow)',
      'value position: relative (offsets ignored)',
    ]);
  });
});

describe('pagination', () => {
  const converted = (body: string, head = '') => {
    const { template, unsupported } = htmlToTemplate(page(body, head));
    expect(validateTemplate(template).ok).toBe(true);
    const section = template.sections[0] as { body: Block[]; page: object };
    return {
      body: section.body as (Block & Record<string, unknown>)[],
      page: section.page,
      unsupported,
    };
  };

  test('maps break rules, orphans and widows onto the blocks of the body', () => {
    const { body, unsupported } = converted(
      '<h2 style="break-after: avoid">A</h2><p style="orphans: 3; widows: 4">b</p>' +
        '<p style="break-before: right">c</p><p>d</p><p style="break-before: avoid">e</p>' +
        '<div style="page-break-inside: avoid; border: 1pt solid">f</div>',
    );
    expect(
      body.map((b) => [b.keepWithNext, b.orphans, b.widows, b.breakBefore, b.keepTogether]),
    ).toEqual([
      [true, undefined, undefined, undefined, undefined],
      [undefined, 3, 4, undefined, undefined],
      [undefined, undefined, undefined, 'oddPage', undefined],
      [true, undefined, undefined, undefined, undefined],
      [undefined, undefined, undefined, undefined, undefined],
      [undefined, undefined, undefined, undefined, true],
    ]);
    expect(unsupported).toEqual([]);
  });

  test('keeps rows whole when they ask, and reports rules inside a box', () => {
    const { body, unsupported } = converted(
      '<style>td, th { padding: 4pt }</style><table><thead><tr><th>h</th></tr></thead>' +
        '<tr style="break-inside: avoid"><td>a</td></tr></table>' +
        '<div style="border: 1pt solid"><p>x</p><p style="widows: 3">y</p></div>',
    );
    expect(body[0]).toMatchObject({ t: 'table', headerRows: 1, allowRowSplit: false });
    expect(unsupported).toEqual(['orphans and widows inside a box']);
  });

  test('page options can mirror the margins', () => {
    const { template } = htmlToTemplate('<p>a</p>', { page: { mirrored: true } });
    expect(template.sections[0]?.page).toMatchObject({ mirrored: true });
  });

  test('gives the first page its own margins above and below', () => {
    const { page: setup, unsupported } = converted(
      '<p>a</p>',
      '<style>@page { margin: 20pt } @page :first { margin-top: 60pt; margin-left: 30pt } ' +
        '@page :left { margin: 0 } @page { @top-left-corner { content: "x" } } body { margin: 0 }</style>',
    );
    expect(setup).toMatchObject({
      margins: { top: 20, right: 20, bottom: 20, left: 20 },
      firstPageMargins: { top: 60 },
    });
    expect(unsupported).toEqual([
      '@page :first margin left or right',
      '@page :left margin',
      'page margin box @top-left-corner',
    ]);
  });
});

describe('bookmarks', () => {
  test('headings of the asked levels with text become bookmarks', () => {
    const { template } = htmlToTemplate(
      '<h1>One</h1><h2>Two</h2><h3>Three</h3><h2> </h2><h2><img src="asset:x" style="height: 9pt"></h2>',
      { bookmarks: [1, 2] },
    );
    const body = template.sections[0]?.body as (Block & { bookmark?: boolean })[];
    expect(body.map((b) => b.bookmark === true)).toEqual([true, true, false, false]);
    expect(validateTemplate(template).ok).toBe(true);
    const none = htmlToTemplate('<h1>One</h1>').template.sections[0]?.body as Block[];
    expect('bookmark' in (none[0] as object)).toBe(false);
  });
});

describe('running headers and footers', () => {
  const sectionOf = (head: string, body = '<p>a</p>') => {
    const { template, unsupported } = htmlToTemplate(page(body, head));
    expect(validateTemplate(template).ok).toBe(true);
    return { section: template.sections[0] as Record<string, unknown>, unsupported };
  };

  test('margin boxes with page counters become the footer, set in the middle of the margin', () => {
    const { section, unsupported } = sectionOf(
      '<style>@page { margin: 40pt; @bottom-right { content: "Page " counter(page) " of " counter(pages, upper-roman); font-size: 8pt; color: #555 } }</style>',
    );
    const footer = section.footer as { default: (Block & { runs: Run[]; paragraph: object })[] };
    expect(footer.default).toHaveLength(1);
    expect(footer.default[0]?.runs).toEqual([
      { r: 'text', text: 'Page ' },
      { r: 'pageNumber' },
      { r: 'text', text: ' of ' },
      { r: 'pageCount', format: 'I' },
    ]);
    expect(footer.default[0]?.paragraph).toMatchObject({ align: 'end' });
    expect(section.page).toMatchObject({ footerDistance: 15.2 });
    expect(section.header).toBeUndefined();
    expect(unsupported).toEqual([]);
  });

  test('a running element stands in the header, and :first can take it away', () => {
    const { section } = sectionOf(
      '<style>.top { position: running(top) } @page { @top-left { content: element(top) } @top-right { content: "x" } } @page :first { @top-left { content: none } @top-right { content: none } }</style>',
      '<div class="top">Northwind</div><p>body</p>',
    );
    const header = section.header as { default: Block[]; first: null };
    expect(header.first).toBeNull();
    expect(header.default[0]).toMatchObject({ t: 'row' });
    const row = header.default[0] as Block & { children: (Block & { runs: Run[] })[] };
    expect(row.children.map((c) => c.t)).toEqual(['paragraph', 'stack', 'paragraph']);
    expect(text(row.children[0]?.runs ?? [])).toBe('Northwind');
    expect(text((section.body as (Block & { runs: Run[] })[])[0]?.runs ?? [])).toBe('body');
  });

  test(':left and :right margin boxes become the even-page variant', () => {
    const { section, unsupported } = sectionOf(
      '<style>@page { @bottom-right { content: counter(page) } } @page :left { @bottom-right { content: none } @bottom-left { content: counter(page) } } @page :right { @top-right { content: "Odd" } }</style>',
    );
    const footer = section.footer as Record<string, (Block & { paragraph?: object })[]>;
    expect(Object.keys(footer).sort()).toEqual(['default', 'even']);
    expect(footer.default?.[0]?.paragraph).toMatchObject({ align: 'end' });
    expect(footer.even?.[0]?.paragraph).toBeUndefined();
    const header = section.header as Record<string, unknown>;
    expect(header.even).toBeNull();
    expect(header.default).toHaveLength(1);
    expect(unsupported).toEqual([]);
  });

  test(':first wins over :right on the first page', () => {
    const { section } = sectionOf(
      '<style>@page :right { @top-center { content: "R" } } @page :first { @top-center { content: "F" } }</style>',
    );
    const header = section.header as Record<string, (Block & { runs: Run[] })[]>;
    expect(text(header.first?.[0]?.runs ?? [])).toBe('F');
    expect(text(header.default?.[0]?.runs ?? [])).toBe('R');
    expect(header.even).toBeNull();
  });

  test('reports content it cannot show', () => {
    const { section, unsupported } = sectionOf(
      '<style>@page { @top-center { content: attr(title) } @bottom-center { content: element(nope) } @left-middle { content: "x" } }</style>',
    );
    expect(section.header).toBeUndefined();
    expect(unsupported).toEqual([
      'page margin box @left-middle',
      'running element nope (none in the document)',
      'value content: attr(title)',
    ]);
  });
});

describe('drawing', () => {
  test('dashed and dotted borders become dashed strokes', () => {
    const [box] = blocks(
      page(
        '<div style="border: 2pt dashed #333; border-bottom-style: dotted">a</div><div style="border: 1pt double">b</div>',
      ),
    ) as (Block & { border: Record<string, unknown> })[];
    expect(box?.border.top).toEqual({
      width: 2,
      paint: { kind: 'solid', color: '#333333' },
      dash: [6, 6],
    });
    expect(box?.border.bottom).toMatchObject({ dash: [0, 4], cap: 'round' });
    expect(htmlToTemplate(page('<div style="border: 1pt double">b</div>')).unsupported).toEqual([
      'value border-style: double (as solid)',
    ]);
  });

  test('an inline background highlights its text, also inside other inline elements', () => {
    const p = first(
      page('<p>a <span style="background: #ffe0e0">b <b>c</b></span> <mark>d</mark></p>'),
    );
    expect(p.runs.map((r) => (r as { marks?: { highlight?: string } }).marks?.highlight)).toEqual([
      undefined,
      '#ffe0e0',
      '#ffe0e0',
      undefined,
      '#ffff00',
    ]);
  });
});

describe('gradients', () => {
  test('a linear gradient fills a box, with stops spread as in CSS', () => {
    const [box] = blocks(
      page(
        '<div style="background: linear-gradient(90deg, #fff, rgb(0, 0, 255) 75%, red); padding: 4pt">a</div>' +
          '<div style="background-image: linear-gradient(to top, #000, #fff)">b</div>',
      ),
    ) as (Block & { background: unknown })[];
    expect(box?.background).toEqual({
      kind: 'linear',
      angle: 90,
      stops: [
        { at: 0, color: '#ffffff' },
        { at: 0.75, color: '#0000ff' },
        { at: 1, color: '#ff0000' },
      ],
    });
    const { template, unsupported } = htmlToTemplate(
      page(
        '<div style="background: linear-gradient(to top right, #000, #111 , #222, #333 60%); height: 1pt">x</div>' +
          '<div style="background: radial-gradient(#000, #fff)">y</div>',
      ),
    );
    expect(validateTemplate(template).ok).toBe(true);
    const corner = template.sections[0]?.body[0] as Block & {
      background: { angle: number; stops: { at: number }[] };
    };
    expect(corner.background.angle).toBe(45);
    expect(corner.background.stops.map((s) => s.at)).toEqual([0, 0.2, 0.4, 0.6]);
    expect(unsupported).toEqual([
      'linear-gradient to a corner (as 45 degree steps)',
      'property height (outside an image or a positioned box)',
      'value background: radial-gradient(...)',
    ]);
  });
});

describe('rounded corners and opacity', () => {
  test('a box takes one corner radius and an opacity, which a list gets from a stack', () => {
    const { template, unsupported } = htmlToTemplate(
      page(
        '<div style="background: #eee; border-radius: 6pt; opacity: 0.5">a</div>' +
          '<ul style="opacity: 40%"><li>b</li></ul>' +
          '<div style="border-radius: 2pt 4pt; border: 1pt solid; border-left-color: red">c</div>' +
          '<div style="border-radius: 50%; background: #eee">d</div>' +
          '<img src="asset:pic" style="border-radius: 3pt / 5pt; opacity: .25">',
      ),
    );
    expect(validateTemplate(template).ok).toBe(true);
    const [box, list, uneven, flowing, image] = (template.sections[0]?.body ?? []) as (Block &
      Record<string, unknown>)[];
    expect(box).toMatchObject({ t: 'stack', cornerRadius: 6, opacity: 0.5 });
    // The list's margins stand around the stack that fades it.
    expect((list?.children as Block[] | undefined)?.[0]).toMatchObject({
      t: 'stack',
      opacity: 0.4,
    });
    expect(uneven?.cornerRadius).toBeUndefined();
    expect(flowing?.cornerRadius).toBeUndefined();
    expect(image).toMatchObject({ t: 'image', cornerRadius: 3, opacity: 0.25 });
    expect(unsupported).toEqual([
      'corners with different radii (as the largest)',
      'elliptical corners (as round ones)',
      'percentage corner radius on a box in the flow',
      'rounded corners with border sides that differ (as square corners)',
    ]);
  });

  test('an empty positioned box becomes a rounded shape, its corner inside the border', () => {
    const { template } = htmlToTemplate(
      page(
        '<div style="position: absolute; top: 0; left: 0; width: 40pt; height: 20pt; border: 2pt solid #000; border-radius: 50%; opacity: 0.3"></div>',
      ),
    );
    const layer = JSON.stringify(template);
    expect(layer).toContain('"cornerRadius":11');
    expect(layer).toContain('"opacity":0.3');
  });
});

describe('options from a caller', () => {
  test('page settings win over @page, and extra style sheets come last', () => {
    const html = page(
      '<p>a</p>',
      '<style>@page { size: A5; margin: 10mm } p { color: red }</style>',
    );
    const { template } = htmlToTemplate(html, {
      page: { size: 'B5', orientation: 'landscape', margins: { top: 50 } },
      css: ['p { color: blue }'],
    });
    const setup = template.sections[0]?.page;
    expect(setup?.size).toEqual({ width: 708.66, height: 498.9 });
    // The body's own margin, 8px, is added to the page's.
    expect(setup?.margins).toEqual({ top: 56, right: 34.35, bottom: 34.35, left: 34.35 });
    expect(look(html, 0).color).toBe('#ff0000');
    const restyled = htmlToTemplate(html, { css: ['p { color: blue }'] }).template;
    const p = restyled.sections[0]?.body[0] as Block & { runs: Run[]; style?: string };
    const run = p.runs[0] as { marks?: { color?: string } };
    const named = restyled.styles?.[p.style ?? ''];
    expect(run.marks?.color ?? named?.color).toBe('#0000ff');
  });
});

describe('header and footer fields', () => {
  test('class fields and {{name}} fields become page numbers or text, never HTML', () => {
    const fields = {
      classes: { pageNumber: 'page', totalPages: 'pages', title: 'title' },
      value: (name: string) =>
        name === 'page'
          ? ({ kind: 'page', format: 'i' } as const)
          : name === 'pages'
            ? ({ kind: 'pages' } as const)
            : name === 'title'
              ? ({ kind: 'text', text: '<b>Q1</b>' } as const)
              : undefined,
    };
    const { template, unsupported } = htmlToTemplate(
      '<p><span class="title">x</span> · Page <span class="pageNumber"></span> of {{ pages }} {{nope}}</p>',
      { fields },
    );
    const p = template.sections[0]?.body[0] as Block & { runs: Run[] };
    expect(p.runs.map((r) => (r.r === 'text' ? r.text : r.r))).toEqual([
      '<b>Q1</b>',
      ' · Page ',
      'pageNumber',
      ' of ',
      'pageCount',
      ' {{nope}}',
    ]);
    expect(p.runs[2]).toEqual({ r: 'pageNumber', format: 'i' });
    expect(unsupported).toEqual(['field nope']);
    // Without fields, the same text stays as it is.
    const plain = first('<p>{{page}}</p>');
    expect(text(plain.runs)).toBe('{{page}}');
  });
});

describe('font families', () => {
  test('the first family with fonts is used, sans-serif is Noto Sans, others are reported', () => {
    const html = page(
      '<p style="font-family: \'Brand Serif\', serif">a</p><p style="font-family: Courier, sans-serif">b</p><p style="font-family: monospace">c</p>',
    );
    const { template, unsupported } = htmlToTemplate(html, { fonts: ['Brand Serif'] });
    const [a, b, c] = (template.sections[0]?.body ?? []) as (Block & { runs: Run[] })[];
    const font = (block: typeof a) =>
      (block?.runs[0] as { marks?: { font?: string } } | undefined)?.marks?.font;
    expect(font(a)).toBe('font-1');
    expect(font(b)).toBeUndefined();
    expect(font(c)).toBeUndefined();
    expect(template.fonts).toEqual([
      { id: 'body', family: 'Noto Sans', source: 'builtin' },
      { id: 'font-1', family: 'Brand Serif', source: 'builtin' },
    ]);
    expect(unsupported).toEqual(['value font-family: monospace']);
    expect(validateTemplate(template).ok).toBe(true);
  });

  test('monospace, and code by default, is JetBrains Mono where it is there (adr/0230)', () => {
    const html = page('<p style="font-family: ui-monospace, monospace">a</p><pre>b</pre>');
    const { template, unsupported } = htmlToTemplate(html, { fonts: ['JetBrains Mono'] });
    const [a, b] = (template.sections[0]?.body ?? []) as (Block & { runs: Run[] })[];
    const font = (block: typeof a) =>
      (block?.runs[0] as { marks?: { font?: string } } | undefined)?.marks?.font;
    expect(font(a)).toBe('font-1');
    expect(font(b)).toBe('font-1');
    expect(template.fonts?.[1]).toEqual({
      id: 'font-1',
      family: 'JetBrains Mono',
      source: 'builtin',
    });
    expect(unsupported).toEqual([]);
  });
});

describe('QR codes and barcodes', () => {
  test('pageloom-qr and pageloom-barcode on their own lines become blocks', () => {
    const html =
      '<p><pageloom-qr value="https://x.test/?a=1&amp;b=2" alt="Pay"></pageloom-qr></p>' +
      '<p><pageloom-barcode value="12345" symbology="ean13" style="width: 120pt"></pageloom-barcode></p>';
    const [qr, wrapped] = blocks(html);
    expect((qr as Block & { children: Block[] }).children[0]).toMatchObject({
      t: 'qr',
      value: 'https://x.test/?a=1&b=2',
      alt: 'Pay',
    });
    expect(JSON.stringify(wrapped)).toContain('"t":"barcode","value":"12345","symbology":"ean13"');
    expect(validateTemplate(htmlToTemplate(html).template).ok).toBe(true);
  });

  test('inside text or without a value, a code is left out and reported', () => {
    const { unsupported, template } = htmlToTemplate(
      '<p>Scan <pageloom-qr value="x"></pageloom-qr></p><p><pageloom-barcode></pageloom-barcode></p>',
    );
    expect(unsupported).toEqual([
      'pageloom-barcode without a value',
      'pageloom-qr inside a line of text',
    ]);
    expect(JSON.stringify(template)).not.toContain('"qr"');
  });
});

describe('ruby (adr/0226)', () => {
  test('each rt puts its text over the base before it; rp is left out', () => {
    const { template } = htmlToTemplate(
      page('<p>Visit <ruby>東<rp>(</rp><rt>とう</rt><rp>)</rp>京<rt>きょう</rt></ruby> soon</p>'),
    );
    expect(validateTemplate(template).ok).toBe(true);
    const runs = (template.sections[0]!.body[0] as Block & { runs: Run[] }).runs;
    const rubies = runs.filter((run) => run.r === 'ruby');
    expect(rubies.map((run) => [run.base, run.text])).toEqual([
      ['東', 'とう'],
      ['京', 'きょう'],
    ]);
    expect(text(runs)).toBe('Visit [ruby][ruby] soon');
  });

  test('a base with no annotation stays plain text', () => {
    expect(text(first(page('<p><ruby>plain<rt></rt>tail</ruby></p>')).runs)).toBe('plaintail');
  });
});
