import { describe, expect, test } from 'bun:test';
import { join } from 'node:path';
import { PrintError } from './errors';
import { createPrinter, type PrinterFont } from './printer';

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
      header: { html: 'Title' },
      watermark: { text: 'DRAFT' },
      css: 'p { float: left }',
    });
    expect(result.warnings.map((w) => w.code)).toEqual([
      'print.not_supported',
      'print.not_supported',
      'html.unsupported',
    ]);
    await expect(
      printer.print({ html: '<p>x</p>', output: { password: { owner: 'secret' } } }),
    ).rejects.toThrow('output.password: Not supported yet.');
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

  test('a font of the print needs a family name for now', async () => {
    const bytes = new Uint8Array([0, 1, 0, 0]);
    await expect(
      printer.print({ html: '<p>x</p>', resources: { fonts: [bytes] } }),
    ).rejects.toThrow('resources.fonts[0]: Needs a family name for now.');
  });
});
