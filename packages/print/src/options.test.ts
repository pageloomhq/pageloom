import { describe, expect, test } from 'bun:test';
import { PrintError } from './errors';
import { DEFAULTS, length, pageRanges, resolveOptions } from './options';

/** The code and path of the error an input throws, or `ok`. */
const refused = (input: unknown) => {
  try {
    resolveOptions(input);
    return 'ok';
  } catch (error) {
    if (!(error instanceof PrintError)) throw error;
    return `${error.code} ${error.path}`;
  }
};

describe('lengths', () => {
  test('numbers are points, and units convert as in CSS', () => {
    expect(length(12)).toBe(12);
    expect(length('12pt')).toBe(12);
    expect(length('1in')).toBe(72);
    expect(length('16px')).toBe(12);
    expect(length('25.4mm')).toBeCloseTo(72, 10);
    expect(length('2.54cm')).toBeCloseTo(72, 10);
    expect(length('0')).toBe(0);
  });

  test('anything else is refused', () => {
    for (const bad of [
      '12',
      ' 12pt',
      '12 pt',
      'pt',
      '0x1fmm',
      '1e999mm',
      '-1mm',
      'NaNpt',
      '12em',
      NaN,
      -3,
      null,
    ]) {
      expect(() => length(bad)).toThrow(PrintError);
    }
    expect(() => length('20000pt')).toThrow('14400');
  });
});

describe('page ranges', () => {
  test('pages and ranges, in the order given', () => {
    expect(pageRanges('1-3, 5,7 - 8', 'r')).toEqual([
      [1, 3],
      [5, 5],
      [7, 8],
    ]);
    for (const bad of ['', '0', '3-1', '1-', 'a', '1.5', '1,,2']) {
      expect(() => pageRanges(bad, 'r')).toThrow(PrintError);
    }
  });
});

describe('options', () => {
  test('defaults: A4 portrait, 20 mm margins, no header, tagged and compressed', () => {
    const resolved = resolveOptions({ html: '<p>Hi</p>' });
    const twenty = DEFAULTS.margin;
    expect(twenty).toBeCloseTo(56.693, 3);
    expect(resolved.page).toEqual({
      size: 'A4',
      orientation: 'portrait',
      margins: { top: twenty, right: twenty, bottom: twenty, left: twenty },
      mirrorMargins: false,
    });
    expect([resolved.header, resolved.footer]).toEqual([null, null]);
    expect(resolved.pageNumbers).toEqual({ start: 1, format: '1' });
    expect(resolved.bookmarks).toEqual([1, 2, 3]);
    expect(resolved.output).toMatchObject({ tagged: true, compress: true, pdfA: false });
    expect(resolved.output.createdAt).toBeUndefined();
    expect(resolved.limits).toEqual({
      maxPages: 1_000,
      maxHtmlBytes: 10_000_000,
      timeoutMs: 30_000,
      strictResources: false,
    });
  });

  test('bleed is a length up to an inch; crop marks a flag (adr/0129)', () => {
    const page = resolveOptions({
      html: '<p>Hi</p>',
      page: { bleed: '3mm', cropMarks: true },
    }).page;
    expect(page.bleed).toBeCloseTo(8.504, 3);
    expect(page.cropMarks).toBe(true);
    expect(() => resolveOptions({ html: '<p>Hi</p>', page: { bleed: '2in' } })).toThrow('1 inch');
  });

  test('output colour is rgb or cmyk, and cmyk is not PDF/A (adr/0130)', () => {
    expect(resolveOptions({ html: 'x' }).output.color).toBe('rgb');
    expect(resolveOptions({ html: 'x', output: { color: 'cmyk' } }).output.color).toBe('cmyk');
    expect(() => resolveOptions({ html: 'x', output: { color: 'cmyk', pdfA: '2b' } })).toThrow(
      'Not allowed with output.pdfA',
    );
    expect(() => resolveOptions({ html: 'x', output: { color: 'gray' } })).toThrow(PrintError);
  });

  test('the example of the spec resolves, lengths in points', () => {
    const logo = new Uint8Array([1, 2]);
    const resolved = resolveOptions({
      html: '<p>x</p>',
      css: 'p { color: red }',
      data: { customer: { name: 'Northwind' } },
      page: { size: 'A4', margins: { top: '30mm', right: '18mm', bottom: '22mm', left: '18mm' } },
      header: { html: '<span class="title"></span>' },
      footer: { html: 'Page <span class="pageNumber"></span>', height: '12mm', distance: 20 },
      firstPage: { header: null },
      resources: { images: { logo }, fonts: [new Uint8Array([0])] },
      watermark: { text: 'DRAFT', opacity: 0.12 },
      output: { tagged: true, password: { owner: 'secret', permissions: ['print'] } },
      metadata: { title: 'Invoice INV-2041', language: 'en' },
    });
    expect(resolved.css).toEqual(['p { color: red }']);
    expect(resolved.page.margins.top).toBeCloseTo(85.039, 3);
    expect(resolved.header).toEqual({ html: '<span class="title"></span>', height: 'auto' });
    expect(resolved.footer?.height).toBeCloseTo(34.016, 3);
    expect(resolved.footer?.distance).toBe(20);
    expect(resolved.firstPage).toEqual({ header: null });
    expect(resolved.watermark).toEqual({ text: 'DRAFT', opacity: 0.12, angle: -45, pages: 'all' });
    expect(resolved.output.password).toEqual({ owner: 'secret', permissions: ['print'] });
    expect(resolved.resources.images.logo).toBe(logo);
  });

  test('a custom size, one margin for all sides, bookmarks off', () => {
    const resolved = resolveOptions({
      html: '',
      page: { size: { width: '100mm', height: 200 }, margins: '1in', orientation: 'landscape' },
      bookmarks: false,
      pageNumbers: { start: 0, format: 'i' },
      output: { createdAt: '2027-01-31T09:30:00Z' },
    });
    expect(resolved.page.size).toEqual({ width: (100 * 72) / 25.4, height: 200 });
    expect(resolved.page.margins).toEqual({ top: 72, right: 72, bottom: 72, left: 72 });
    expect(resolved.bookmarks).toEqual([]);
    expect(resolved.pageNumbers).toEqual({ start: 0, format: 'i' });
    expect(resolved.output.createdAt).toBe('2027-01-31T09:30:00Z');
    expect(resolveOptions({ html: '', bookmarks: { levels: [3, 1, 1] } }).bookmarks).toEqual([
      1, 3,
    ]);
  });

  test('a wrong option throws print.invalid_options with its path', () => {
    expect(refused(null)).toBe('print.invalid_options ');
    expect(refused({})).toBe('print.invalid_options html');
    expect(refused({ html: '', colour: 'red' })).toBe('print.invalid_options colour');
    expect(refused({ html: '', page: { size: 'A11' } })).toBe('print.invalid_options page.size');
    expect(refused({ html: '', page: { margins: { top: '1em' } } })).toBe(
      'print.invalid_options page.margins.top',
    );
    expect(refused({ html: '', page: { size: { width: 0, height: 10 } } })).toBe(
      'print.invalid_options page.size.width',
    );
    expect(refused({ html: '', header: { html: 1 } })).toBe('print.invalid_options header.html');
    expect(refused({ html: '', lastPage: { footer: { html: '', height: 'tall' } } })).toBe(
      'print.invalid_options lastPage.footer.height',
    );
    expect(refused({ html: '', watermark: { opacity: 0.5 } })).toBe(
      'print.invalid_options watermark',
    );
    expect(refused({ html: '', watermark: { text: 'x', opacity: 2 } })).toBe(
      'print.invalid_options watermark.opacity',
    );
    expect(refused({ html: '', variables: { a: 1 } })).toBe('print.invalid_options variables.a');
    expect(refused({ html: '', data: null })).toBe('print.invalid_options data');
    expect(refused({ html: '', resources: { images: { logo: [1] } } })).toBe(
      'print.invalid_options resources.images.logo',
    );
    expect(
      refused({ html: '', resources: { fonts: [{ data: new Uint8Array(), weight: 1.5 }] } }),
    ).toBe('print.invalid_options resources.fonts[0].weight');
    expect(refused({ html: '', output: { password: { owner: '' } } })).toBe(
      'print.invalid_options output.password.owner',
    );
    expect(refused({ html: '', output: { password: { owner: 'a', user: 'b\n' } } })).toBe(
      'print.invalid_options output.password.user',
    );
    const signature = { certificate: new Uint8Array(1), key: new Uint8Array(1) };
    expect(refused({ html: '', output: { signature, password: { owner: 'o' } } })).toBe(
      'print.invalid_options output.signature',
    );
    expect(
      refused({ html: '', output: { signature: { ...signature, timestampUrl: 'https://tsa' } } }),
    ).toBe('print.invalid_options output.signature.timestampUrl');
    expect(refused({ html: '', output: { signature: { ...signature, timestamp: 'x' } } })).toBe(
      'print.invalid_options output.signature.timestamp',
    );
    expect(refused({ html: '', output: { createdAt: 'yesterday' } })).toBe(
      'print.invalid_options output.createdAt',
    );
    expect(refused({ html: '', output: { pdfA: '1a' } })).toBe('print.invalid_options output.pdfA');
    // An e-invoice: CII XML whose profile agrees with the one given, PDF/A-3b (adr/0175).
    const cii =
      '<rsm:CrossIndustryInvoice><ram:GuidelineSpecifiedDocumentContextParameter><ram:ID>urn:factur-x.eu:1p0:minimum</ram:ID>';
    expect(resolveOptions({ html: '', output: { invoice: { xml: cii } } }).output).toMatchObject({
      pdfA: '3b',
      invoice: { profile: 'MINIMUM' },
    });
    expect(refused({ html: '', output: { invoice: { xml: cii, profile: 'BASIC' } } })).toBe(
      'print.invalid_options output.invoice.profile',
    );
    expect(refused({ html: '', output: { invoice: { xml: '<Invoice/>' } } })).toBe(
      'print.invalid_options output.invoice.xml',
    );
    expect(refused({ html: '', output: { invoice: { xml: cii }, pdfA: '2b' } })).toBe(
      'print.invalid_options output.pdfA',
    );
    const taken = { name: 'factur-x.xml', data: new Uint8Array(1), mime: 'text/xml' };
    expect(refused({ html: '', attachments: [taken], output: { invoice: { xml: cii } } })).toBe(
      'print.invalid_options attachments',
    );
    // PDF/UA needs a title, a language and tags (adr/0174).
    const named = { title: 'T', language: 'en' };
    expect(refused({ html: '', metadata: named, output: { pdfUA: '1' } })).toBe('ok');
    expect(refused({ html: '', metadata: named, output: { pdfUA: '2' } })).toBe(
      'print.invalid_options output.pdfUA',
    );
    expect(refused({ html: '', metadata: { language: 'en' }, output: { pdfUA: '1' } })).toBe(
      'print.invalid_options metadata.title',
    );
    expect(refused({ html: '', metadata: { title: 'T' }, output: { pdfUA: '1' } })).toBe(
      'print.invalid_options metadata.language',
    );
    expect(refused({ html: '', metadata: named, output: { pdfUA: '1', tagged: false } })).toBe(
      'print.invalid_options output.tagged',
    );
    expect(refused({ html: '', toc: { enabled: true, levels: [7] } })).toBe(
      'print.invalid_options toc.levels[0]',
    );
    expect(refused({ html: '', limits: { maxPages: 0 } })).toBe(
      'print.invalid_options limits.maxPages',
    );
    expect(refused({ html: '', helpers: { up: 'x' } })).toBe('print.invalid_options helpers.up');
    // Left out and undefined are the same.
    expect(refused({ html: '', css: undefined, page: { size: undefined } })).toBe('ok');
  });

  test('the error message names the path', () => {
    expect(() => resolveOptions({ html: '', page: { orientation: 'up' } })).toThrow(
      'page.orientation: Must be one of portrait, landscape.',
    );
  });
});
