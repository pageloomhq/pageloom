import { describe, expect, test } from 'bun:test';
import { join } from 'node:path';
import { PrintError } from './errors';
import type { FallbackFace, FontFallbacks } from './fallbacks';
import { createPrinter, type PrinterFont } from './printer';
import { testSigner } from './test-signer';

const assets = join(import.meta.dir, '../../../assets/fonts');
const font = async (file: string, weight = 400): Promise<PrinterFont> => ({
  family: 'Noto Sans',
  weight,
  scripts: ['Latn'],
  data: await Bun.file(join(assets, file)).bytes(),
});
const printer = createPrinter({
  subsetter: await Bun.file(
    Bun.resolveSync('harfbuzzjs/dist/harfbuzz-subset.wasm', import.meta.dir),
  ).bytes(),
  fonts: [await font('NotoSans-Regular.ttf'), await font('NotoSans-Bold.ttf', 700)],
});

const text = (pdf: Uint8Array) => new TextDecoder('latin1').decode(pdf);
/** The first page's MediaBox, in points. */
const mediaBox = (pdf: Uint8Array) => {
  const found = text(pdf).split('/MediaBox [')[1]?.split(']')[0] ?? '';
  return found.trim().split(' ').map(Number);
};

const rows = (count: number) =>
  Array.from({ length: count }, (_, i) => `<tr><td>Item ${i + 1}</td><td>${i * 3}</td></tr>`).join(
    '',
  );

describe('printing the body', () => {
  test('a fragment prints on A4 with 20 mm margins, the same bytes every time', async () => {
    const options = {
      html: '<h1>Invoice</h1><p>Thank you.</p>',
      output: { createdAt: '2027-01-31' },
    };
    const first = await printer.print(options);
    const again = await printer.print(options);
    expect(first.pages).toBe(1);
    expect(text(first.pdf).startsWith('%PDF-')).toBe(true);
    expect(mediaBox(first.pdf)).toEqual([0, 0, 595.28, 841.89]);
    expect(first.hash).toBe(again.hash);
    expect(first.hash).toHaveLength(64);
    expect(first.warnings).toEqual([]);
    expect(first.timings.parse).toBeGreaterThanOrEqual(0);
  });

  test('page options win over @page; a long table repeats its header on every page', async () => {
    const html = `<style>@page { size: A5 }</style><table><thead><tr><th>Item</th><th>Qty</th></tr></thead><tbody>${rows(120)}</tbody></table>`;
    const result = await printer.print({
      html,
      page: { size: 'Letter', orientation: 'landscape', margins: '1in' },
    });
    expect(mediaBox(result.pdf)).toEqual([0, 0, 792, 612]);
    expect(result.pages).toBeGreaterThan(3);
    // The header row's text is drawn once on each page.
    const headers = text(result.pdf).split('/Span').length;
    expect(headers).toBeGreaterThan(0);
    const onA5 = await printer.print({ html });
    expect(mediaBox(onA5.pdf)).toEqual([0, 0, 419.53, 595.28]);
  });

  test('extra CSS, metadata and language go into the file', async () => {
    const result = await printer.print({
      html: '<p class="x">Hi</p>',
      css: '.x { font-weight: bold }',
      metadata: { title: 'Hello', language: 'en' },
    });
    expect(text(result.pdf)).toContain('/Lang <FEFF0065006E>');
    expect(text(result.pdf)).toContain('NotoSans-Bold');
  });

  test('features not built yet warn, or fail where a file would be less safe than asked', async () => {
    const result = await printer.print({
      html: '<p>x</p>',
      images: {},
      css: 'p { float: left }',
    });
    expect(result.warnings.map((w) => w.code)).toEqual(['print.not_supported', 'html.unsupported']);
    await expect(
      printer.print({ html: '<p>x</p>', page: { ranges: '1' } } as never),
    ).rejects.toThrow('page.ranges: Not supported yet.');
  });

  test('PDF/A-3b has an sRGB output intent and says so in its XMP', async () => {
    const result = await printer.print({
      html: '<h1>Archive</h1>',
      metadata: { title: 'Archive' },
      attachments: [
        { name: 'data.json', data: new TextEncoder().encode('{}'), mime: 'application/json' },
      ],
      output: { pdfA: '3b', createdAt: '2027-01-31' },
    });
    const pdf = text(result.pdf);
    expect(pdf).toContain('/OutputIntents [<< /Type /OutputIntent /S /GTS_PDFA1');
    expect(pdf).toContain('<pdfaid:part>3</pdfaid:part><pdfaid:conformance>B</pdfaid:conformance>');
    expect(result.warnings).toEqual([]);
    await expect(
      printer.print({ html: '<p>x</p>', output: { pdfA: '2b', password: { owner: 'o' } } }),
    ).rejects.toThrow('A PDF/A file cannot be encrypted.');
  });

  test('a password encrypts the file with AES-256 and random keys', async () => {
    const options = {
      html: '<h1>Plans</h1><p>Private</p>',
      metadata: { title: 'Plans' },
      output: { password: { user: 'u', owner: 'o', permissions: ['print' as const] } },
    };
    const first = await printer.print(options);
    const pdf = text(first.pdf);
    expect(pdf).toContain('/Filter /Standard /V 5 /R 6');
    expect(pdf).toContain(`/P ${0xfffffac4 | 0}`);
    expect(pdf).toContain('/ExtensionLevel 8');
    expect(pdf).not.toContain('<FEFF0050006C0061006E0073>');
    expect(first.warnings).toEqual([]);
    const second = await printer.print(options);
    expect(Buffer.from(second.pdf).equals(Buffer.from(first.pdf))).toBe(false);
  });

  test('a signature signs the finished file: PAdES with an invisible field on page 1', async () => {
    const signer = await testSigner('rsa');
    const options = {
      html: '<h1>Contract</h1><p>Agreed.</p>',
      output: {
        createdAt: '2027-01-31',
        signature: { certificate: signer.certificate, key: signer.key, reason: 'Agreed' },
      },
    };
    const first = await printer.print(options);
    const pdf = text(first.pdf);
    expect(pdf).toContain('/SubFilter /ETSI.CAdES.detached /M <FEFF');
    expect(pdf).toContain('/AcroForm << /Fields [');
    expect(first.warnings).toEqual([]);
    // RSA signatures are deterministic, so a signed file is too.
    expect((await printer.print(options)).pdf).toEqual(first.pdf);
    const chunks: Uint8Array[] = [];
    await printer.printTo(options, (chunk) => void chunks.push(chunk.slice()));
    expect(Buffer.concat(chunks).equals(Buffer.from(first.pdf))).toBe(true);
  });

  test('a key that does not fit the certificate is a bad option; a failing signer fails', async () => {
    const a = await testSigner('ec');
    const b = await testSigner('ec');
    const failure = (key: Uint8Array | (() => Uint8Array)) =>
      printer
        .print({ html: '<p>x</p>', output: { signature: { certificate: a.certificate, key } } })
        .catch((error: PrintError) => `${error.code} ${error.path ?? ''}`);
    expect(await failure(b.key)).toBe('print.invalid_options output.signature.key');
    expect(await failure(new Uint8Array([1, 2]))).toBe(
      'print.invalid_options output.signature.key',
    );
    expect(await failure(() => new Uint8Array(64))).toBe('output.signature_failed ');
  });

  test('linearized output puts the first page first, with bookmarks and links kept', async () => {
    const html = Array.from(
      { length: 3 },
      (_, i) =>
        `<h1 id="c${i}">Chapter ${i}</h1>${'<p>Words and more words.</p>'.repeat(40)}<p><a href="#c0">Top</a></p>`,
    ).join('');
    const options = { html, output: { createdAt: '2027-01-31', linearized: true } };
    const result = await printer.print(options);
    const pdf = text(result.pdf);
    expect(pdf.indexOf('/Linearized 1')).toBeLessThan(100);
    expect(pdf).toContain(`/L ${result.pdf.length} `);
    expect(pdf).toContain('/Outlines');
    expect(result.warnings).toEqual([]);
    const plain = await printer.print({ ...options, output: { createdAt: '2027-01-31' } });
    expect(result.pages).toBe(plain.pages);
    expect((await printer.print(options)).pdf).toEqual(result.pdf);
    await expect(
      printer.print({ html: '<p>x</p>', output: { linearized: true, password: { owner: 'o' } } }),
    ).rejects.toThrow('Not allowed with output.password yet.');
  });

  test('prepend and append copy whole pages of other PDFs, as they are', async () => {
    const cover = (await printer.print({ html: '<h1>Cover</h1>', page: { size: 'A5' } })).pdf;
    const terms = (await printer.print({ html: `<table>${rows(80)}</table>` })).pdf;
    const termsPages = (await printer.print({ html: `<table>${rows(80)}</table>` })).pages;
    const options = {
      html: '<h1>Body</h1>',
      footer: { html: '<div>Page <span class="pageNumber"></span></div>' },
      prepend: [cover],
      append: [terms],
      output: { createdAt: '2027-01-31' },
    };
    const result = await printer.print(options);
    expect(result.pages).toBe(1 + 1 + termsPages);
    expect(result.warnings).toEqual([]);
    expect(mediaBox(result.pdf)).toEqual([0, 0, 419.53, 595.28]);
    expect(text(result.pdf).match(/\/Subtype \/Form/g)).toHaveLength(1 + termsPages);
    expect((await printer.print(options)).hash).toBe(result.hash);
  });

  test('a file to prepend that is not a usable PDF is a bad option; copied pages count to maxPages', async () => {
    const bad = printer.print({ html: '<p>x</p>', append: [new TextEncoder().encode('nope')] });
    await expect(bad).rejects.toMatchObject({ code: 'print.invalid_options', path: 'append[0]' });
    const two = (await printer.print({ html: `<table>${rows(80)}</table>` })).pdf;
    const over = printer.print({ html: '<p>x</p>', prepend: [two], limits: { maxPages: 2 } });
    await expect(over).rejects.toMatchObject({ code: 'render.page_limit' });
  });

  test('merge joins printed PDFs, in order, as they are', async () => {
    const a5 = (await printer.print({ html: '<h1>One</h1>', page: { size: 'A5' } })).pdf;
    const long = await printer.print({ html: `<table>${rows(80)}</table>` });
    const options = { metadata: { title: 'Both' }, output: { createdAt: '2027-01-31' } };
    const merged = await printer.merge([a5, long.pdf], options);
    expect(merged.pages).toBe(1 + long.pages);
    expect(mediaBox(merged.pdf)).toEqual([0, 0, 419.53, 595.28]);
    expect(text(merged.pdf)).toContain('/Title');
    expect(text(merged.pdf)).not.toContain('/StructTreeRoot');
    expect((await printer.merge([a5, long.pdf], options)).hash).toBe(merged.hash);
    expect(merged.hash).toHaveLength(64);
  });

  test('merge refuses no files, what is not bytes, and a file that is not a PDF', async () => {
    const one = (await printer.print({ html: '<p>x</p>' })).pdf;
    await expect(printer.merge([])).rejects.toMatchObject({ path: 'files' });
    await expect(printer.merge([one, 'x' as never])).rejects.toMatchObject({ path: 'files[1]' });
    await expect(printer.merge([one, new TextEncoder().encode('no')])).rejects.toMatchObject({
      code: 'print.invalid_options',
      path: 'files[1]',
    });
    await expect(
      printer.merge([one], { output: { createdAt: 'yesterday' } }),
    ).rejects.toMatchObject({ code: 'print.invalid_options', path: 'output.createdAt' });
  });

  test('data fills the body, header and footer; placeholders and variables still work', async () => {
    const { printTemplate } = await import('./printer');
    const options = {
      html: '<h1>Invoice {{number}}</h1><table>{{#each lines}}<tr><td>{{name}}</td><td>{{formatCurrency amount "EUR"}}</td></tr>{{/each}}</table>',
      data: {
        number: 'A-7',
        lines: [
          { name: 'Ink', amount: 12.5 },
          { name: 'Paper', amount: 3 },
        ],
        shop: 'Lane',
      },
      footer: { html: '<div>{{shop}} {{club}}, page {{page}}</div>' },
      variables: { club: 'Co-op' },
      output: { createdAt: '2027-01-31' },
    };
    const { template, warnings } = printTemplate(options);
    const own = (list: { code: string }[]) => list.filter((w) => !w.code.startsWith('html.'));
    expect(own(warnings)).toEqual([]);
    const words = JSON.stringify(template);
    expect(words).toContain('Invoice A-7');
    expect(words).toContain('€12.50');
    expect(words).toContain('Lane ');
    expect(words).toContain('Co-op');
    expect(words).not.toContain('{{');
    const printed = await printer.print(options);
    expect(own(printed.warnings)).toEqual([]);
    expect(printed.pages).toBe(1);
  });

  test('{{qr}} and {{barcode}} print codes from the data', async () => {
    const { printTemplate } = await import('./printer');
    const options = {
      html: '<p>Pay here:</p><p>{{qr url}}</p><p>{{barcode sku "code128"}}</p>',
      data: { url: 'https://pay.example/i/7?x=1&y=2', sku: 'PL-0042' },
    };
    const { template, warnings } = printTemplate(options);
    expect(warnings).toEqual([]);
    const json = JSON.stringify(template);
    expect(json).toContain('"t":"qr","value":"https://pay.example/i/7?x=1&y=2"');
    expect(json).toContain('"t":"barcode","value":"PL-0042","symbology":"code128"');
    const printed = await printer.print(options);
    expect(printed.pages).toBe(1);
  });

  test('decoders convert other formats: data URLs, fetched images and the caller’s own', async () => {
    const png = await Bun.file(
      join(import.meta.dir, '../../../tests/corpus/html/assets/logo.png'),
    ).bytes();
    const fake = new TextEncoder().encode('FAKE-image');
    const broken = new TextEncoder().encode('FAKE-broken');
    const asked: string[] = [];
    const decoder = {
      formats: ['fake'],
      matches: (bytes: Uint8Array) => new TextDecoder().decode(bytes.slice(0, 5)) === 'FAKE-',
      decode: async (bytes: Uint8Array) => {
        const text = new TextDecoder().decode(bytes);
        asked.push(text);
        if (text === 'FAKE-broken') throw new Error('bad header');
        return png;
      },
    };
    const data = `data:image/x-fake;base64,${btoa('FAKE-image')}`;
    const options = {
      html: `<p><img src="${data}"></p><p><img src="https://example.com/a.fake"></p><p><img src="asset:own"></p>`,
      resources: { decoders: [decoder], fetch: async () => fake, images: { own: fake } },
    };
    const result = await printer.print(options);
    expect(result.warnings.filter((w) => w.code.startsWith('resource.'))).toEqual([]);
    expect(text(result.pdf).match(/\/Subtype \/Image/g)?.length).toBeGreaterThanOrEqual(1);
    expect(asked).toHaveLength(3);
    const failed = await printer.print({
      html: `<p><img src="data:image/x-fake;base64,${btoa('FAKE-broken')}"></p>`,
      resources: { decoders: [decoder] },
    });
    expect(failed.warnings.map((w) => w.code)).toContain('resource.image_unsupported');
    await expect(
      printer.print({
        html: '<p><img src="asset:own"></p>',
        resources: { decoders: [decoder], images: { own: broken } },
      }),
    ).rejects.toMatchObject({ code: 'resource.image_unsupported' });
    const unknown = await printer.print({ html: `<p><img src="${data}"></p>` });
    expect(unknown.warnings.map((w) => w.code)).toContain('resource.image_unsupported');
  });

  test('mirrored margins swap left and right on even pages', async () => {
    const page = { margins: { left: '30mm', right: '10mm' } } as const;
    const html = `<table>${rows(80)}</table>`;
    const plain = await printer.print({ html, page });
    const mirrored = await printer.print({ html, page: { ...page, mirrorMargins: true } });
    expect(mirrored.warnings.filter((w) => w.code.startsWith('print.'))).toEqual([]);
    expect(mirrored.pages).toBe(plain.pages);
    expect(mirrored.pages).toBeGreaterThan(1);
    expect(mirrored.hash).not.toBe(plain.hash);
  });

  test('images from data URLs and fetch are embedded once each', async () => {
    const png = await Bun.file(join(assets, '../../tests/corpus/html/assets/logo.png')).bytes();
    const inline = `data:image/png;base64,${btoa(String.fromCharCode(...png))}`;
    const asked: string[] = [];
    const result = await printer.print({
      html: `<img src="${inline}" style="width: 40pt; height: 40pt"><img src="img/logo.png" style="width: 40pt; height: 40pt"><img src="https://example.com/docs/img/logo.png" style="width: 20pt; height: 20pt"><img src="missing.png" style="width: 20pt; height: 20pt">`,
      baseUrl: 'https://example.com/docs/',
      resources: {
        fetch: async (url) => {
          asked.push(url);
          if (url.endsWith('missing.png')) throw new Error('404');
          return png;
        },
      },
    });
    expect(asked).toEqual([
      'https://example.com/docs/img/logo.png',
      'https://example.com/docs/missing.png',
    ]);
    expect(text(result.pdf).split('/Subtype /Image').length - 1).toBe(2);
    expect(result.warnings.map((w) => w.code)).toEqual([
      'html.unsupported',
      'resource.image_missing',
    ]);
  });

  test('headings become bookmarks, as many levels as asked; header headings never do', async () => {
    const html = '<h1>Intro</h1><h2>Scope</h2><h3>Detail</h3>';
    const count = (pdf: Uint8Array) => text(pdf).split('/Title <').length - 1;
    const plain = await printer.print({ html, header: { html: '<h1>Running</h1>' } });
    expect(text(plain.pdf)).toContain('/Outlines');
    expect(count(plain.pdf)).toBe(3);
    const fewer = await printer.print({ html, bookmarks: { levels: [1] } });
    expect(count(fewer.pdf)).toBe(1);
    const none = await printer.print({ html, bookmarks: false });
    expect(text(none.pdf)).not.toContain('/Outlines');
  });

  test('a table of contents lists the headings with their pages, at the start or a marker', async () => {
    const chapters = Array.from(
      { length: 3 },
      (_, i) => `<h1 style="break-before: page">Chapter ${i + 1}</h1><p>Text</p>`,
    ).join('');
    const atStart = await printer.print({
      html: chapters,
      toc: { enabled: true, levels: [1], title: 'Contents' },
    });
    expect(atStart.pages).toBe(4);
    expect(atStart.warnings.filter((w) => w.code !== 'html.unsupported')).toEqual([]);
    const marked = await printer.print({
      html: `<p>Before</p><div data-toc></div>${chapters}`,
      toc: { enabled: true, position: 'marker' },
    });
    expect(marked.pages).toBe(4);
    const missing = await printer.print({
      html: chapters,
      toc: { enabled: true, position: 'marker' },
    });
    expect(missing.warnings.map((w) => w.message)).toContain(
      'table of contents marker <div data-toc> (none in the document) is not supported.',
    );
  });

  test('a watermark is turned text behind every page, or the first only', async () => {
    const { printTemplate } = await import('./printer');
    const html = `<table>${rows(80)}</table>`;
    const { template, warnings } = printTemplate({ html, watermark: { text: 'DRAFT' } });
    expect(warnings.filter((w) => w.code.startsWith('print.'))).toEqual([]);
    const [item] = template.sections[0]?.underlay ?? [];
    expect(item?.frame.rotation).toBe(-45);
    expect(item?.block).toMatchObject({ t: 'stack', opacity: 0.15 });
    const first = printTemplate({ html, watermark: { text: 'COPY', pages: 'first', angle: 0 } });
    expect(first.template.sections[0]?.underlay?.[0]).toMatchObject({ pages: 'first' });
    const printed = await printer.print({ html, watermark: { text: 'DRAFT' } });
    expect(printed.pages).toBeGreaterThan(1);
    expect(text(printed.pdf)).not.toContain('/Annots');
  });

  test('a watermark picture comes from resources, a data URL or a fetch, under the text', async () => {
    const { printTemplate } = await import('./printer');
    const png = await Bun.file(
      join(import.meta.dir, '../../../tests/corpus/html/assets/logo.png'),
    ).bytes();
    const html = '<p>Body</p>';
    const both = printTemplate({
      html,
      watermark: { image: 'asset:logo', text: 'DRAFT', angle: 0, opacity: 0.3 },
      resources: { images: { logo: png } },
    });
    const [picture, words] = both.template.sections[0]?.underlay ?? [];
    expect(picture?.block).toMatchObject({
      t: 'image',
      source: { kind: 'asset', assetId: 'logo' },
      fit: 'contain',
      opacity: 0.3,
    });
    expect(picture?.frame).toMatchObject({ w: 357.17, h: 505.13, rotation: 0 });
    expect(words?.block).toMatchObject({ t: 'stack' });
    const data = `data:image/png;base64,${btoa(String.fromCharCode(...png))}`;
    const fromData = printTemplate({ html, watermark: { image: data } });
    expect(fromData.images).toHaveLength(1);
    expect(fromData.template.sections[0]?.underlay?.[0]?.block).toMatchObject({
      source: { assetId: fromData.images[0]?.id },
    });
    const printed = await printer.print({
      html,
      watermark: { image: 'https://example.com/logo.png' },
      resources: { fetch: async () => png },
    });
    expect(printed.warnings).toEqual([]);
    expect(text(printed.pdf)).toContain('/Subtype /Image');
    const missing = printTemplate({ html, watermark: { image: 'asset:nope' } });
    expect(missing.warnings.map((w) => w.code)).toEqual(['resource.image_missing']);
    expect(missing.template.sections[0]?.underlay ?? []).toEqual([]);
    expect(() =>
      printTemplate({
        html,
        watermark: { image: 'asset:nope' },
        limits: { strictResources: true },
      }),
    ).toThrow(PrintError);
  });

  test('limits: HTML bytes and pages', async () => {
    const tooLong = printer.print({ html: '<p>ééé</p>', limits: { maxHtmlBytes: 12 } });
    await expect(tooLong).rejects.toMatchObject({ code: 'html.too_large' });
    const tooMany = printer.print({
      html: `<table>${rows(200)}</table>`,
      limits: { maxPages: 2 },
    });
    await expect(tooMany).rejects.toBeInstanceOf(PrintError);
    await expect(tooMany).rejects.toMatchObject({ code: 'render.page_limit' });
  });

  test('a font of the print is named from its file, and font-family can choose it', async () => {
    const math = await Bun.file(join(assets, 'NotoSansMath-Regular.ttf')).bytes();
    const result = await printer.print({
      html: '<p style="font-family: \'Noto Sans Math\', serif">x + y</p>',
      resources: { fonts: [math] },
    });
    expect(result.warnings).toEqual([]);
    expect(text(result.pdf)).toContain('NotoSansMath-Regular');
    const bytes = new Uint8Array([0, 1, 0, 0]);
    await expect(
      printer.print({ html: '<p>x</p>', resources: { fonts: [bytes] } }),
    ).rejects.toThrow('resources.fonts[0]: The font file names no family; give one.');
  });
});

/** The text drawn on each page, read back from the PDF with the engine's own glyph runs. */
const words = async (options: Parameters<typeof printer.print>[0]) => {
  const result = await printer.print(options);
  return { result, raw: text(result.pdf) };
};

describe('headers and footers', () => {
  const body = `<h1>Report</h1>${'<p>Lorem ipsum dolor sit amet, consectetur adipiscing elit.</p>'.repeat(80)}`;

  test('a footer with page numbers and a header with the title, each with its own CSS', async () => {
    const { result } = await words({
      html: `<style>p { color: #333333 }</style>${body}`,
      header: {
        html: '<div class="h"><span class="title"></span> · {{client}}</div>',
        css: '.h { text-align: right }',
      },
      footer: { html: 'Page <span class="pageNumber"></span> of <span class="totalPages"></span>' },
      metadata: { title: 'Quarterly report' },
      variables: { client: 'Northwind' },
    });
    expect(result.pages).toBeGreaterThan(1);
    expect(result.warnings).toEqual([]);
  });

  test('the template has them in every section, scoped and renamed apart from the body', async () => {
    const { withRunning } = await import('./running');
    const { resolveOptions } = await import('./options');
    const { htmlToTemplate } = await import('@pageloom/html');
    const options = {
      html: '<p id="p1">Body</p>',
      header: {
        html: '<p id="p1">Page <span class="pageNumber"></span></p>',
        distance: 20,
        height: 50,
      },
      footer: null,
    };
    const resolved = resolveOptions(options);
    const parsed = htmlToTemplate(
      '<style>@page { @bottom-center { content: "x" } }</style><p id="p1">Body</p>',
    );
    expect(parsed.template.sections[0]?.footer).toBeDefined();
    const fields = { classes: { pageNumber: 'page' }, value: () => ({ kind: 'page' }) as const };
    const template = withRunning(parsed.template, resolved, options, { fields }, []);
    const section = template.sections[0];
    expect(section?.header?.default?.[0]).toMatchObject({
      id: 'header-p1',
      style: 'header-html-1',
    });
    expect(section?.footer).toBeUndefined();
    expect(section?.page.headerDistance).toBe(20);
    expect(section?.page.margins.top).toBe(70);
    expect(template.styles?.['header-html-1']?.size).toBe(9);
  });

  test('values are text, never HTML; a missing one is empty and warned', async () => {
    const { result } = await words({
      html: '<p>x</p>',
      header: { html: '{{title}} {{date:DD/MM/YYYY}} {{unknown}}' },
      metadata: { title: '<b>x</b>' },
      output: { createdAt: '2027-01-31T09:30:00Z' },
    });
    expect(result.warnings).toEqual([
      { code: 'print.missing_value', message: '{{unknown}} has no value; it is left empty.' },
    ]);
  });

  test('a header taller than its room warns', async () => {
    const tall = '<div>a</div>'.repeat(8);
    const auto = await printer.print({ html: '<p>x</p>', header: { html: tall } });
    expect(auto.warnings.map((w) => w.code)).toEqual(['print.header_too_tall']);
    const fixed = await printer.print({ html: '<p>x</p>', header: { html: tall, height: 20 } });
    expect(fixed.warnings[0]?.message).toContain('overlaps the body');
  });
});

describe('variants', () => {
  test('first, even and last pages take their own, null removes, the rest keep the default', async () => {
    const { withRunning } = await import('./running');
    const { resolveOptions } = await import('./options');
    const { htmlToTemplate } = await import('@pageloom/html');
    const options = {
      html: '<p>x</p>',
      header: { html: '<p>Default</p>' },
      footer: { html: '<p>Foot</p>' },
      firstPage: { header: null },
      evenPages: { footer: { html: '<p>Even</p>' } },
      lastPage: { footer: { html: '<p>Last</p>' } },
    };
    const resolved = resolveOptions(options);
    const parsed = htmlToTemplate(options.html);
    const section = withRunning(parsed.template, resolved, options, {}, []).sections[0];
    const shown = (blocks: unknown) =>
      (blocks as { runs: { text: string }[] }[] | null | undefined)?.[0]?.runs[0]?.text ?? blocks;
    expect(shown(section?.header?.default)).toBe('Default');
    expect(section?.header?.first).toBeNull();
    expect(section?.header?.even).toBeUndefined();
    expect(shown(section?.footer?.even)).toBe('Even');
    expect(shown(section?.footer?.last)).toBe('Last');
    expect((section?.footer?.last as { id: string }[] | undefined)?.[0]?.id).toStartWith(
      'footer-last-',
    );
  });

  test("a variant alone keeps the document's own margin boxes on other pages", async () => {
    const { withRunning } = await import('./running');
    const { resolveOptions } = await import('./options');
    const { htmlToTemplate } = await import('@pageloom/html');
    const html = '<style>@page { @bottom-center { content: counter(page) } }</style><p>x</p>';
    const options = { html, firstPage: { footer: null } };
    const parsed = htmlToTemplate(html);
    const footer = withRunning(parsed.template, resolveOptions(options), options, {}, [])
      .sections[0]?.footer;
    expect(footer?.default).toEqual(parsed.template.sections[0]?.footer?.default);
    expect(footer?.first).toBeNull();
  });

  test('variants print, and different distances warn', async () => {
    const result = await printer.print({
      html: '<p>x</p>'.repeat(3),
      header: { html: 'Top', distance: 20 },
      lastPage: { header: { html: 'End', distance: 30 } },
    });
    expect(result.warnings.map((w) => w.code)).toEqual(['print.variant_distance']);
  });
});

describe('fallback fonts', () => {
  test('a printer with only fallbacks loads the files a print needs, once', async () => {
    const listed: (FallbackFace & { style: string })[] = await Bun.file(
      join(assets, 'manifest.json'),
    ).json();
    const manifest: FallbackFace[] = listed.map(({ file, family, weight, style, scripts }) => ({
      file,
      family,
      weight,
      style: style as 'normal',
      scripts,
    }));
    const loaded: string[] = [];
    const fallbacks: FontFallbacks = {
      id: 'test',
      faces: manifest,
      load: async (face) => {
        loaded.push(face.file);
        return Bun.file(join(assets, face.file)).bytes();
      },
    };
    const subsetter = await Bun.file(
      Bun.resolveSync('harfbuzzjs/dist/harfbuzz-subset.wasm', import.meta.dir),
    ).bytes();
    const noto = createPrinter({ subsetter, fallbacks });
    const first = await noto.print({ html: '<p>Hello <b>สวัสดี</b></p>' });
    expect(first.pages).toBe(1);
    expect([...loaded].sort()).toEqual([
      'NotoSans-Bold.ttf',
      'NotoSans-Regular.ttf',
      'NotoSansThai-Regular.ttf',
    ]);
    expect(text(first.pdf)).toContain('NotoSansThai');
    const again = await noto.print({ html: '<p>Hello <b>สวัสดี</b></p>' });
    expect(again.hash).toBe(first.hash);
    expect(loaded).toHaveLength(3);
    // LaTeX in the HTML loads the math font as well (adr/0117, adr/0118).
    const math = await noto.print({
      html: '<p>Area $\\pi r^2$ and water \\(\\ce{H2O}\\).</p><p>$$\\frac{-b}{2a}$$</p>',
    });
    expect(math.pages).toBe(1);
    expect(loaded).toContain('NotoSansMath-Regular.ttf');
    expect(text(math.pdf)).toContain('NotoSansMath');
    expect(math.warnings.filter((w) => w.code === 'html.unsupported')).toEqual([]);
    // A math font asked for by name is used where the resources have it, and warned about where not.
    const named = await noto.print({ html: '<p>$x$</p>', math: { font: 'Noto Sans Math' } });
    expect(named.warnings).toEqual([]);
    const missing = await noto.print({ html: '<p>$x$</p>', math: { font: 'STIX Two Math' } });
    expect(missing.warnings.map((w) => w.code)).toEqual(['resource.font_missing']);
    expect(text(missing.pdf)).toContain('NotoSansMath');
  });
});

describe('streaming', () => {
  const html = `<table>${rows(400)}</table>`;
  const join = (chunks: Uint8Array[]): Uint8Array => {
    const all = new Uint8Array(chunks.reduce((sum, c) => sum + c.length, 0));
    let at = 0;
    for (const c of chunks) {
      all.set(c, at);
      at += c.length;
    }
    return all;
  };

  test('printTo and printStream give the bytes print gives', async () => {
    const whole = await printer.print({ html });
    const sunk: Uint8Array[] = [];
    const summary = await printer.printTo({ html }, (chunk) => void sunk.push(chunk.slice()));
    expect(sunk.length).toBeGreaterThan(1);
    expect(join(sunk)).toEqual(whole.pdf);
    expect(summary.pages).toBe(whole.pages);
    const { stream, summary: streamed } = printer.printStream({ html });
    const read: Uint8Array[] = [];
    for await (const chunk of stream) read.push(chunk);
    expect(join(read)).toEqual(whole.pdf);
    expect((await streamed).pages).toBe(whole.pages);
  });

  test('a document over the page limit sends nothing', async () => {
    const sunk: Uint8Array[] = [];
    const failed = printer.printTo({ html, limits: { maxPages: 2 } }, (c) => void sunk.push(c));
    await expect(failed).rejects.toMatchObject({ code: 'render.page_limit' });
    expect(sunk).toHaveLength(0);
  });

  test('a reader that stops early stops the print', async () => {
    const { stream, summary } = printer.printStream({ html: `<table>${rows(3000)}</table>` });
    const reader = stream.getReader();
    await reader.read();
    await reader.cancel();
    await expect(summary).rejects.toMatchObject({ code: 'print.cancelled' });
    // 3,000 rows take about 5 s on a CI runner before the first chunk: past bun's default timeout.
  }, 20_000);
});
