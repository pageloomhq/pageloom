import { describe, expect, test } from 'bun:test';
import { fromWkhtmltopdfArgs } from './wkhtmltopdf';

describe('fromWkhtmltopdfArgs', () => {
  test('page size, orientation and margins in millimetres by default', () => {
    const call = fromWkhtmltopdfArgs([
      '-s',
      'Letter',
      '-O',
      'Landscape',
      '-T',
      '20',
      '--margin-left',
      '1in',
      'in.html',
      'out.pdf',
    ]);
    expect(call.options.page).toEqual({
      size: 'Letter',
      orientation: 'landscape',
      margins: { top: '20mm', right: '10mm', bottom: '10mm', left: '1in' },
    });
    expect([call.input, call.output]).toEqual(['in.html', 'out.pdf']);
    expect(call.warnings).toEqual([]);
  });

  test('text headers and footers with [page] and [topage]; HTML ones are named', () => {
    const call = fromWkhtmltopdfArgs([
      '--footer-center',
      'Page [page] of [topage] <x>',
      '--footer-font-size',
      '8',
      '--footer-spacing',
      '5',
      '--header-html',
      'h.html',
      '--title',
      'Report',
      'in.html',
      'out.pdf',
    ]);
    expect(call.options.footer?.html).toContain('Page {{page}} of {{pages}} &lt;x&gt;');
    expect(call.options.footer?.html).toContain('font-size: 8pt');
    expect(call.options.footer?.distance).toBe('5mm');
    expect(call.headerHtml).toBe('h.html');
    expect(call.options.metadata).toEqual({ title: 'Report' });
  });

  test('what is not supported warns; harmless flags do not', () => {
    const call = fromWkhtmltopdfArgs([
      '--print-media-type',
      '--javascript-delay',
      '500',
      '--grayscale',
      '--no-outline',
      '--foo',
      'a.html',
      'b.html',
      'out.pdf',
    ]);
    expect(call.warnings.map((w) => w.message.split(' ')[0])).toEqual([
      '--grayscale',
      '--javascript-delay',
      '--foo',
      'Only',
    ]);
    expect(call.options.bookmarks).toBe(false);
  });
});
