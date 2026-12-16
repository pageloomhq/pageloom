import { describe, expect, test } from 'bun:test';
import { join } from 'node:path';
import { createPrinter } from '../printer';
import { fromPuppeteerOptions } from './puppeteer';

describe('fromPuppeteerOptions', () => {
  test('format, margins and orientation; Letter and no margins by default, as in Puppeteer', () => {
    expect(fromPuppeteerOptions({}).options.page).toEqual({
      size: 'Letter',
      margins: { top: '0px', right: '0px', bottom: '0px', left: '0px' },
    });
    const { options, warnings } = fromPuppeteerOptions({
      format: 'a4',
      landscape: true,
      margin: { top: '1cm', bottom: 40, left: '0.5in' },
    });
    expect(options.page).toEqual({
      size: 'A4',
      orientation: 'landscape',
      margins: { top: '1cm', right: '0px', bottom: '40px', left: '0.5in' },
    });
    expect(warnings).toEqual([]);
    expect(fromPuppeteerOptions({ format: 'tabloid' }).options.page?.size).toBe('Tabloid');
    expect(fromPuppeteerOptions({ width: 800, height: '600px' }).options.page?.size).toEqual({
      width: '800px',
      height: '600px',
    });
    expect(fromPuppeteerOptions({ preferCSSPageSize: true }).options.page).toEqual({});
  });

  test('header and footer templates only with displayHeaderFooter; defaults like Puppeteer’s', () => {
    const on = fromPuppeteerOptions({
      displayHeaderFooter: true,
      footerTemplate: '<div><span class="pageNumber"></span></div>',
    }).options;
    expect(on.footer).toEqual({ html: '<div><span class="pageNumber"></span></div>' });
    expect(on.header?.html).toContain('class="title"');
    expect(
      fromPuppeteerOptions({ displayHeaderFooter: true, headerTemplate: '' }).options.header,
    ).toBeNull();
    const off = fromPuppeteerOptions({ headerTemplate: '<p>x</p>' });
    expect(off.options.header).toBeUndefined();
    expect(off.warnings).toHaveLength(1);
  });

  test('what cannot be matched warns', () => {
    const { warnings, options } = fromPuppeteerOptions({
      printBackground: false,
      pageRanges: '1-2',
      scale: 0.8,
      path: 'out.pdf',
      outline: false,
      tagged: true,
      somethingElse: 1,
    });
    expect(warnings.map((w) => w.message.split(' ')[0])).toEqual([
      'printBackground:',
      'pageRanges',
      'scale',
      'path',
      'somethingElse',
    ]);
    expect(options.bookmarks).toBe(false);
    expect(options.output).toEqual({ tagged: true });
  });

  test('a Puppeteer call prints with its own templates', async () => {
    const assets = join(import.meta.dir, '../../../../assets/fonts');
    const printer = createPrinter({
      subsetter: await Bun.file(
        Bun.resolveSync('harfbuzzjs/dist/harfbuzz-subset.wasm', import.meta.dir),
      ).bytes(),
      fonts: [
        {
          family: 'Noto Sans',
          scripts: ['Latn'],
          data: await Bun.file(join(assets, 'NotoSans-Regular.ttf')).bytes(),
        },
      ],
    });
    const { options } = fromPuppeteerOptions({
      format: 'A4',
      margin: { top: '25mm', bottom: '25mm', left: '15mm', right: '15mm' },
      displayHeaderFooter: true,
      headerTemplate: '<div style="font-size: 9px"><span class="title"></span></div>',
      footerTemplate:
        '<div style="font-size: 9px">Page <span class="pageNumber"></span> of <span class="totalPages"></span></div>',
    });
    const result = await printer.print({
      ...options,
      html: '<h1>Hello</h1>',
      metadata: { title: 'Doc' },
    });
    expect(result.pages).toBe(1);
    expect(result.warnings.filter((w) => w.code.startsWith('print.'))).toEqual([]);
  });
});
