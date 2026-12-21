import { describe, expect, setDefaultTimeout, test } from 'bun:test';
import fc from 'fast-check';
import { lintTemplate } from '../../lint/linter';
import type { Block, CanvasItem, TemplateDocument } from '../../model/types';
import { validateTemplate } from '../../model/validate';
import { loadTemplate, saveTemplate } from '../../serialize/load';
import { convertPdfme, type PdfmeOptions, type PdfmeResult } from './convert';
import allFields from './fixtures/all-fields.json';
import existingPdf from './fixtures/existing-pdf.json';
import invoice from './fixtures/invoice.json';
import multiPage from './fixtures/multi-page.json';
import olderFormat from './fixtures/older-format.json';

const A4 = { width: 595.28, height: 841.89 };
const pdfOptions: PdfmeOptions = { basePdf: { assetId: 'ast_form', pages: [A4, A4] } };

const SAMPLES: [string, unknown, PdfmeOptions][] = [
  ['invoice', invoice, {}],
  ['multi-page', multiPage, {}],
  ['older format', olderFormat, {}],
  ['all fields', allFields, {}],
  ['existing PDF', existingPdf, pdfOptions],
];

function converted(input: unknown, options?: PdfmeOptions) {
  const result = convertPdfme(input, options);
  if (!result.ok) throw new Error(JSON.stringify(result.errors, null, 2));
  return result;
}

function canvas(template: TemplateDocument, page = 0): CanvasItem[] {
  const [body] = template.sections[page]?.body ?? [];
  if (body?.t !== 'canvas') throw new Error('The body is not a canvas.');
  return (body as Extract<Block, { t: 'canvas' }>).children;
}

function item(items: CanvasItem[], name: string): CanvasItem {
  const found = items.find((i) => i.block.name === name);
  if (!found) throw new Error(`No block named ${name}.`);
  return found;
}

// Far above what linear work takes on a slow CI machine (under 3 s), and far below what a
// conversion that has run away takes.
const TIME_LIMIT = 6000;
// Above the limit, so that a slow conversion fails on it with its time.
setDefaultTimeout(15_000);

function quickly(input: unknown) {
  const start = performance.now();
  const result = convertPdfme(input);
  expect(performance.now() - start).toBeLessThan(TIME_LIMIT);
  return result;
}

const codes = (result: Extract<PdfmeResult, { ok: true }>) =>
  new Set<string>(result.warnings.map((w) => w.code));

describe.each(SAMPLES)('%s sample', (_name, input, options) => {
  test('validates and has no lint errors', () => {
    const { template } = converted(input, options);
    expect(validateTemplate(template).ok).toBe(true);
    expect(lintTemplate(template).filter((i) => i.severity === 'error')).toEqual([]);
  });

  test('survives save and load', () => {
    const { template } = converted(input, options);
    const saved = saveTemplate(template);
    if (!saved.ok) throw new Error('Not saved.');
    expect(loadTemplate(saved.json)).toEqual({ ok: true, template });
  });

  test('gives the same output for the same input, and leaves the input alone', () => {
    const copy = structuredClone(input);
    expect(JSON.stringify(converted(input, options))).toBe(
      JSON.stringify(converted(copy, options)),
    );
    expect(copy).toEqual(input);
  });

  test('never inlines embedded files', () => {
    expect(JSON.stringify(converted(input, options).template)).not.toContain('base64');
  });
});

describe('page and position', () => {
  test('a page becomes a section with a page-sized canvas and no margins', () => {
    const { template } = converted(multiPage);
    expect(template.sections).toHaveLength(2);
    expect(template.sections[0]?.page).toEqual({
      size: { width: 419.53, height: 595.28 },
      margins: { top: 0, right: 0, bottom: 0, left: 0 },
    });
    expect(template.sections[0]?.body[0]).toMatchObject({ t: 'canvas', height: 'page' });
  });

  test('millimetres become points, and rotation is kept', () => {
    const items = canvas(converted(multiPage).template);
    expect(item(items, 'title').frame).toEqual({
      x: 28.35,
      y: 28.35,
      w: 362.83,
      h: 34.02,
      rotation: 90,
    });
  });

  test('a shape border stays inside the pdfme box', () => {
    const box = item(canvas(converted(multiPage).template), 'box');
    // 2 mm border: the frame moves in by half of it on each side.
    expect(box.frame).toEqual({ x: 31.18, y: 87.87, w: 164.41, h: 107.72 });
    expect(box.block).toMatchObject({ t: 'shape', kind: 'rect', stroke: { width: 5.67 } });
  });

  test('items below growing content are pushed down', () => {
    const items = canvas(converted(invoice).template);
    expect(items.filter((i) => i.pushDown).map((i) => i.block.name)).toEqual(['thanks', 'payment']);
  });

  test('repeated fields go under every page', () => {
    const { template } = converted(multiPage);
    for (const section of template.sections) {
      expect(section.underlay).toHaveLength(1);
      expect(section.underlay?.[0]?.block).toMatchObject({
        runs: [{ r: 'pageNumber' }, { r: 'text', text: ' / ' }, { r: 'pageCount' }],
      });
    }
    const ids = template.sections.map((s) => s.underlay?.[0]?.block.id);
    expect(new Set(ids).size).toBe(2);
  });

  test('an existing PDF becomes page backgrounds', () => {
    const { template } = converted(existingPdf, pdfOptions);
    expect(template.sections.map((s) => s.page.background)).toEqual([
      { pdf: { assetId: 'ast_form', page: 1 } },
      { pdf: { assetId: 'ast_form', page: 2 } },
    ]);
    expect(canvas(template, 1)).toEqual([]);
  });

  test('an existing PDF needs its pages', () => {
    for (const options of [{}, { basePdf: { assetId: 'a', pages: [] } }]) {
      expect(convertPdfme(existingPdf, options)).toMatchObject({
        ok: false,
        errors: [{ code: 'convert.pdfme_base_pdf' }],
      });
    }
  });
});

describe('content and data', () => {
  test('editable fields become bindings with sample data', () => {
    const result = converted(invoice);
    expect(result.template.sampleData).toEqual({
      invoice_number: 'INV-001',
      billedTo: { company: 'Example Ltd', city: 'Kochi' },
      items: [
        ['Paper', '2', '10.00'],
        ['Ink', '1', '25.00'],
      ],
      payment: 'https://example.com/pay/INV-001',
    });
    const items = canvas(result.template);
    expect(item(items, 'billedTo').block).toMatchObject({
      runs: [
        { r: 'text', text: 'Bill to: ' },
        { r: 'field', path: 'billedTo.company' },
        { r: 'break' },
        { r: 'field', path: 'billedTo.city' },
      ],
    });
    expect(item(items, 'payment').block).toMatchObject({ t: 'qr', value: { binding: 'payment' } });
    expect(codes(result)).toContain('convert.pdfme_renamed');
  });

  test('read-only expressions become fields and page numbers', () => {
    const thanks = item(canvas(converted(invoice).template), 'thanks');
    expect(thanks.block).toMatchObject({
      runs: [
        { text: 'Thank you for invoice ' },
        { r: 'field', path: 'invoice_number' },
        { text: '. Page ' },
        { r: 'pageNumber' },
        { text: ' of ' },
        { r: 'pageCount' },
        { text: '.' },
      ],
    });
  });

  test('a complex expression stays as text', () => {
    const result = converted({
      ...olderFormat,
      schemas: [
        [
          {
            name: 'sum',
            type: 'text',
            position: { x: 0, y: 0 },
            width: 10,
            height: 10,
            readOnly: true,
            content: '{a + b} and {date}',
          },
        ],
      ],
    });
    expect(canvas(result.template)[0]?.block).toMatchObject({
      runs: [{ text: '{a + b} and ' }, { r: 'now', format: 'date' }],
    });
    expect(codes(result)).toContain('convert.pdfme_expression');
  });

  test('text settings become a shared named style', () => {
    const { template, warnings } = converted(invoice);
    const block = item(canvas(template), 'invoice number').block;
    expect(template.styles?.[block.style as string]).toEqual({
      size: 16,
      color: '#333333',
      lineHeight: 1,
      align: 'end',
      font: 'pdfme-font-1',
    });
    expect(template.fonts).toEqual([{ id: 'pdfme-font-1', family: 'NotoSans', source: 'upload' }]);
    expect(warnings).toContainEqual(
      expect.objectContaining({
        code: 'convert.pdfme_vertical_align',
        path: 'schemas[0][1]',
      }),
    );
  });

  test('a bound table reads its rows by position', () => {
    const table = item(canvas(converted(invoice).template), 'items').block;
    expect(table).toMatchObject({
      t: 'table',
      binding: 'items',
      columns: [
        { width: '60%', path: '0', align: 'start' },
        { width: '15%', path: '1', align: 'end' },
        { width: '25%', path: '2', align: 'end' },
      ],
    });
  });

  test('a fixed table without a header keeps its cells', () => {
    const table = item(canvas(converted(allFields).template), 'terms').block;
    expect(table).toMatchObject({
      t: 'table',
      headerRows: 0,
      rows: [[{ blocks: [{ runs: [{ text: 'Net' }] }] }, { blocks: [{ t: 'paragraph' }] }]],
    });
  });

  test('lists keep levels when fixed and bind when editable', () => {
    const items = canvas(converted(multiPage).template, 1);
    expect(item(items, 'points').block).toMatchObject({
      t: 'list',
      ordered: true,
      items: [
        [{ paragraph: { list: { kind: 'number', level: 0 } } }],
        [{ paragraph: { list: { kind: 'number', level: 1 } } }],
        [{ runs: [{ text: 'Second' }] }],
      ],
    });
    expect(item(items, 'tags').block).toMatchObject({ t: 'list', binding: 'tags', items: [] });
  });

  test('embedded files become assets', () => {
    const result = converted(allFields);
    expect(result.assets).toEqual([
      {
        id: 'pdfme-asset-1',
        mediaType: 'image/svg+xml',
        encoding: 'utf8',
        data: '<svg xmlns="http://www.w3.org/2000/svg"></svg>',
      },
      { id: 'pdfme-asset-2', mediaType: 'image/jpeg', encoding: 'base64', data: '/9j/4AAQ' },
      // The file in the unknown field's content.
      { id: 'pdfme-asset-3', mediaType: 'text/plain', encoding: 'base64', data: 'aGk=' },
    ]);
    expect(result.template.sampleData?.photo).toBe('asset:pdfme-asset-2');
  });

  test('every field type has a block', () => {
    const result = converted(allFields);
    expect(canvas(result.template).map((i) => i.block.t)).toEqual([
      'image',
      'image',
      'signature',
      'shape',
      'paragraph',
      'paragraph',
      'paragraph',
      'paragraph',
      'formField',
      'formField',
      'formField',
      'barcode',
      'table',
      'x-pdfme/star-rating',
    ]);
    // The buttons of a radio group share the group's value, each standing for its own name.
    expect(result.template.sampleData?.answer).toBe('no');
    const radios = JSON.stringify(result.template).match(
      /"kind":"radio"[^}]*"options":\["[^"]+"\]/g,
    );
    expect(radios?.length).toBeGreaterThan(0);
    expect(codes(result)).toContain('convert.pdfme_unknown_type');
  });
});

describe('repeated fields', () => {
  const base = { width: 100, height: 100, padding: [0, 0, 0, 0] };
  const field = { name: 'a', type: 'text', position: { x: 0, y: 0 }, width: 9, height: 9 };
  const repeated = (pages: number, ...statics: object[]) => ({
    basePdf: { ...base, staticSchema: statics },
    schemas: Array.from({ length: pages }, () => []),
  });
  const head = Array.from({ length: 200 }, () => 'a');

  test.each([
    ['text', { ...field, readOnly: true, content: 'a\n'.repeat(40_000) }],
    ['table header', { ...field, type: 'table', readOnly: true, head, content: '[]' }],
    ['list', { ...field, type: 'list', readOnly: true, content: 'a\n'.repeat(20_000) }],
  ])('rejects a repeated %s that grows too large over the pages', (_name, schema) => {
    expect(quickly(repeated(1000, schema))).toMatchObject({
      ok: false,
      errors: [{ code: 'convert.pdfme_too_large' }],
    });
  });

  test('are expanded the same way on every page', () => {
    const address = { ...field, name: 'addr', readOnly: true, content: 'x'.repeat(200) };
    const footer = { ...field, name: 'footer', readOnly: true, content: '{addr}' };
    const result = converted({
      basePdf: { ...base, staticSchema: [footer] },
      schemas: [[address], ...Array.from({ length: 599 }, () => [])],
    });
    expect(codes(result)).not.toContain('convert.pdfme_expression');
    expect(result.template.sections[599]?.underlay?.[0]?.block).toMatchObject({
      runs: [{ text: 'x'.repeat(200) }],
    });
  });

  test('a long referenced value is checked once', () => {
    const long = { ...field, name: 'b', readOnly: true, content: 'x'.repeat(10_000_000) };
    const uses = { ...field, name: 'c', readOnly: true, content: '{b}'.repeat(30_000) };
    quickly({ basePdf: base, schemas: [[long, uses]] });
  });
});

describe('embedded files', () => {
  const base = { width: 100, height: 100, padding: [0, 0, 0, 0] };
  const field = { name: 'a', type: 'text', position: { x: 0, y: 0 }, width: 9, height: 9 };
  const url = 'data:image/png;base64,SECRETBYTES';
  const cells = JSON.stringify([[url]]);

  test.each([
    ['an editable image cell', [{ ...field, type: 'table', head: ['a'], content: cells }]],
    ['a fixed image cell', [{ ...field, type: 'table', readOnly: true, content: cells }]],
    ['editable text', [{ ...field, content: url }]],
    ['fixed text', [{ ...field, readOnly: true, content: url }]],
    ['wrapped text', [{ ...field, readOnly: true, content: `${url}\nSECRETBYTES` }]],
    [
      'an expression',
      [
        { ...field, name: 'logo', type: 'image', readOnly: true, content: url },
        { ...field, readOnly: true, content: '{logo}' },
      ],
    ],
    ['a list item', [{ ...field, type: 'list', content: JSON.stringify([url]) }]],
    ['a code', [{ ...field, type: 'qrcode', content: url }]],
    [
      'a variable',
      [{ ...field, type: 'multiVariableText', text: '{v}', content: JSON.stringify({ v: url }) }],
    ],
    ['an option', [{ ...field, type: 'select', options: [url] }]],
    ['a spaced URL', [{ ...field, type: 'x', other: `  ${url}` }]],
    ['an upper case URL', [{ ...field, type: 'x', other: url.replace('data', 'DATA') }]],
    ['JSON in a string', [{ ...field, type: 'x', other: JSON.stringify({ img: url }) }]],
    ['SVG markup', [{ ...field, type: 'x', other: '<svg>SECRETBYTES</svg>' }]],
    ['a long unknown value', [{ ...field, type: 'x', other: 'SECRETBYTES'.repeat(200) }]],
  ])('in %s stay out of the template', (_name, fields) => {
    const result = converted({ basePdf: base, schemas: [fields] });
    expect(JSON.stringify(result.template)).not.toContain('SECRETBYTES');
  });

  test('in a table cell become an asset', () => {
    const table = { ...field, type: 'table', head: ['a'], content: cells };
    const result = converted({ basePdf: base, schemas: [[table]] });
    expect(result.template.sampleData?.a).toEqual([['asset:pdfme-asset-1']]);
    expect(result.assets).toHaveLength(1);
    expect(codes(result)).toContain('convert.pdfme_embedded');
  });
});

describe('size limits', () => {
  const base = { width: 100, height: 100, padding: [0, 0, 0, 0] };
  const field = { name: 'a', type: 'text', position: { x: 0, y: 0 }, width: 9, height: 9 };
  const table = { ...field, type: 'table' };

  test.each([
    ['columns', { ...table, head: Array.from({ length: 1_000_000 }, () => '') }],
    ['empty rows', { ...table, readOnly: true, content: `[${'[],'.repeat(1_000_000)}[]]` }],
  ])('leaves out a table with too many %s', (_name, schema) => {
    const result = quickly({ basePdf: base, schemas: [[schema]] });
    expect(result.ok).toBe(true);
    if (result.ok) expect(codes(result)).toContain('convert.pdfme_table_size');
  });

  test.each([
    ['line breaks', 'a\n'.repeat(49_999)],
    ['expressions', '{date}'.repeat(16_000)],
  ])('rejects too many %s over all fields', (_name, content) => {
    const fields = Array.from({ length: 40 }, () => ({ ...field, readOnly: true, content }));
    expect(quickly({ basePdf: base, schemas: [fields] })).toMatchObject({
      ok: false,
      errors: [{ code: 'convert.pdfme_too_large' }],
    });
  });

  test('an oversized list or table does not take later ones with it', () => {
    const fields = [
      { ...field, type: 'list', readOnly: true, content: 'a\n'.repeat(60_000) },
      { ...table, readOnly: true, head: ['a'], content: '[["x"]]' },
      { ...field, type: 'list', readOnly: true, content: 'a' },
    ];
    const result = converted({ basePdf: base, schemas: [fields] });
    expect(canvas(result.template).map((i) => i.block.t)).toEqual(['table', 'list']);
  });
});

describe('telling files from text', () => {
  const base = { width: 100, height: 100, padding: [0, 0, 0, 0] };
  const field = { name: 'a', type: 'text', position: { x: 0, y: 0 }, width: 9, height: 9 };
  const one = (schema: object) => converted({ basePdf: base, schemas: [[schema]] });

  test.each([
    'To inline an image write data:<type>;base64, followed by the bytes.',
    'Data:input/output specification',
    'data:application/json is rejected',
    '<svg> files are not accepted. Send PNG.',
    'Prefix the value with ;base64, then paste.',
    'Meta data: a/b, c',
  ])('keeps the text %p', (content) => {
    for (const readOnly of [true, false]) {
      const result = one({ ...field, readOnly, content });
      expect(JSON.stringify(result.template)).toContain(content);
      expect(codes(result)).not.toContain('convert.pdfme_embedded');
    }
  });

  test.each([
    '{"img":"data:image/svg+xml;utf8,<svg>SECRET</svg>"}',
    'logo: data:image/svg+xml,%3Csvg%3ESECRET',
    'see data:;base64,SECRET',
    '<!-- made by x --><svg>SECRET</svg>',
    '<!DOCTYPE svg><svg>SECRET</svg>',
    'x\n<svg>\n<path d="SECRET"/>\n</svg>',
    '<?xml version="1.0"?>\n<svg viewBox="0 0 1 1" data-x="SECRET"/>',
  ])('removes the file in %p', (value) => {
    for (const schema of [
      { ...field, readOnly: true, content: value },
      { ...field, content: value },
      { ...field, type: 'table', readOnly: true, content: JSON.stringify([[value]]) },
      { ...field, type: 'unknown', other: value },
    ]) {
      const result = one(schema);
      expect(JSON.stringify(result.template)).not.toContain('SECRET');
      expect(codes(result)).toContain('convert.pdfme_embedded');
    }
  });

  test('an HTTPS URL stays a URL', () => {
    const url = 'https://img.example.com/r?src=data:image/png;base64,AAAA';
    for (const readOnly of [true, false]) {
      const result = one({ ...field, type: 'image', readOnly, content: url });
      expect(JSON.stringify(result.template)).toContain(url);
    }
  });

  test('an unknown field does not warn about its position or empty settings', () => {
    const result = one({ ...field, type: 'star', extra: null });
    expect(codes(result)).not.toContain('convert.pdfme_content');
  });

  test('a header background warning points at the background', () => {
    // The background only matters, and is only read, for light header text.
    const headStyles = { fontColor: '#ffffff', backgroundColor: 'blue' };
    const result = one({ ...field, type: 'table', head: ['a'], headStyles });
    expect(result.warnings).toContainEqual(
      expect.objectContaining({
        code: 'convert.pdfme_color',
        path: 'schemas[0][0].headStyles.backgroundColor',
      }),
    );
  });

  test.each([false, true])('leaves out a fixed list with too many items (repeated: %p)', (on) => {
    const list = { ...field, type: 'list', readOnly: true, content: 'a\n'.repeat(2_000_000) };
    const result = quickly({
      basePdf: { ...base, staticSchema: on ? [list] : [] },
      schemas: [on ? [] : [list]],
    });
    expect(result.ok).toBe(true);
    if (result.ok) expect(codes(result)).toContain('convert.pdfme_list_size');
  });
});

describe('unusual values', () => {
  const base = { width: 100, height: 100, padding: [0, 0, 0, 0] };
  const field = { name: 'a', type: 'text', position: { x: 0, y: 0 }, width: 9, height: 9 };
  const one = (...fields: object[]) => converted({ basePdf: base, schemas: [fields] });
  const first = (result: ReturnType<typeof one>) => canvas(result.template)[0]?.block;

  test.each([
    { ...field, alignment: 'constructor' },
    { ...field, type: 'image', objectPosition: 'constructor toString' },
    { ...field, type: 'table', head: ['a'], columnStyles: { alignment: { 0: '__proto__' } } },
  ])('names of object internals fall back to the default (%#)', (schema) => {
    expect(convertPdfme({ basePdf: base, schemas: [[schema]] }).ok).toBe(true);
  });

  test('light header text is darkened when its background is dropped', () => {
    const table = {
      ...field,
      type: 'table',
      head: ['a'],
      headStyles: { fontColor: '#ffffff', backgroundColor: '#2980ba' },
      bodyStyles: { fontColor: '#222222' },
    };
    const result = one(table);
    expect(first(result)).toMatchObject({
      columns: [{ header: [{ marks: { color: '#222222' } }] }],
    });
    expect(codes(result)).toContain('convert.pdfme_table_header_color');
  });

  test('an unnamed field is not what empty braces mean', () => {
    const result = converted({
      basePdf: { ...base, staticSchema: [{ ...field, name: '', readOnly: true, content: 'LOGO' }] },
      schemas: [[{ ...field, readOnly: true, content: 'set {} and { }' }]],
    });
    expect(first(result)).toMatchObject({ runs: [{ text: 'set {} and { }' }] });
  });

  test('variable text resolves page numbers and keeps unknown variables', () => {
    const result = one({
      ...field,
      type: 'multiVariableText',
      readOnly: true,
      text: '{currentPage}/{totalPages} {missing}',
      content: '{}',
    });
    expect(first(result)).toMatchObject({
      runs: [{ r: 'pageNumber' }, { text: '/' }, { r: 'pageCount' }, { text: ' {missing}' }],
    });
    expect(codes(result)).toContain('convert.pdfme_expression');
  });

  test('variable values may be numbers', () => {
    const result = one({ ...field, type: 'multiVariableText', text: '{n}', content: '{"n":5}' });
    expect(result.template.sampleData?.a).toEqual({ n: '5' });
  });

  test('variable values that are not JSON are reported', () => {
    const result = one({ ...field, type: 'multiVariableText', text: '{n}', content: 'oops' });
    expect(codes(result)).toContain('convert.pdfme_content');
  });

  test.each([
    ['qrcode', 'https://example.com/{id}'],
    ['list', '["{date}"]'],
    ['date', '{date}'],
  ])('an expression left in a fixed %s is reported', (type, content) => {
    expect(codes(one({ ...field, type, readOnly: true, content }))).toContain(
      'convert.pdfme_expression',
    );
  });

  test('long names are shortened', () => {
    const names = ['n'.repeat(201), `${'n'.repeat(201)}!`];
    const result = one(...names.map((name) => ({ ...field, name })));
    const keys = Object.keys(result.template.sampleData ?? {});
    expect(new Set(keys).size).toBe(2);
    expect(keys.every((key) => key.length <= 200)).toBe(true);
    expect(codes(result)).toContain('convert.pdfme_renamed');
  });

  test('a long variable name stays as text', () => {
    const name = 'v'.repeat(201);
    const result = one({ ...field, type: 'multiVariableText', text: `{${name}}`, content: '{}' });
    expect(codes(result)).toContain('convert.pdfme_expression');
  });

  test('well formed fields with any settings always convert', () => {
    const text = fc.constantFrom(
      ...['', 'a', '{a}', '{}', 'constructor', '__proto__', '#fff', '#ffffff', 'a\nb'],
      ...['[["x"]]', '{"a":1}', 'data:image/png;base64,SECRETBYTES', '<svg></svg>'],
    );
    const length = fc.integer({ min: -10, max: 300 });
    const styles = fc.record(
      { fontColor: text, backgroundColor: text, alignment: text, fontSize: length },
      { requiredKeys: [] },
    );
    const schema = fc.record(
      {
        type: fc.constantFrom(
          ...['text', 'multiVariableText', 'select', 'date', 'image', 'svg', 'signature'],
          ...['line', 'rectangle', 'ellipse', 'checkbox', 'radioGroup', 'table', 'list'],
          ...['qrcode', 'ean13', 'unknown'],
        ),
        name: text,
        content: text,
        text,
        readOnly: fc.boolean(),
        width: length,
        height: length,
        rotate: length,
        alignment: text,
        verticalAlignment: text,
        objectPosition: text,
        fontName: text,
        fontColor: text,
        locale: text,
        group: text,
        head: fc.array(text, { maxLength: 3 }),
        headWidthPercentages: fc.array(length, { maxLength: 3 }),
        headStyles: styles,
        bodyStyles: styles,
        columnStyles: fc.record({ alignment: fc.dictionary(fc.constantFrom('0', '1'), text) }),
        options: fc.array(text, { maxLength: 2 }),
      },
      { requiredKeys: ['type'] },
    );
    const fields = fc.array(
      schema.map((extra) => ({ ...field, ...extra })),
      { maxLength: 5 },
    );
    fc.assert(
      fc.property(fields, fields, (page, statics) => {
        const result = converted({
          basePdf: { ...base, staticSchema: statics },
          schemas: [page, page],
        });
        expect(validateTemplate(result.template).ok).toBe(true);
        expect(JSON.stringify(result.template)).not.toContain('SECRETBYTES');
      }),
      { numRuns: 1000 },
    );
  });
});

describe('untrusted input', () => {
  const field = { name: 'a', type: 'text', position: { x: 0, y: 0 }, width: 1, height: 1 };
  const base = { width: 10, height: 10, padding: [0, 0, 0, 0] };

  test.each(
    [
      null,
      'template',
      [],
      {},
      { schemas: [] },
      { basePdf: base, schemas: [] },
      { basePdf: base, schemas: [[null]] },
      { basePdf: base, schemas: [[{ type: 'text' }]] },
      { basePdf: { width: -1, height: 10 }, schemas: [[field]] },
    ].map((input) => ({ input })),
  )('rejects %p', ({ input }) => {
    expect(convertPdfme(input)).toMatchObject({
      ok: false,
      errors: [{ code: 'convert.pdfme_invalid' }],
    });
  });

  test('rejects too many fields', () => {
    const input = { basePdf: base, schemas: [Array.from({ length: 50_001 }, () => field)] };
    expect(convertPdfme(input)).toMatchObject({
      ok: false,
      errors: [{ code: 'convert.pdfme_too_large' }],
    });
  });

  test('names that clash get numbered', () => {
    const fields = ['a b', 'a.b', 'a_b'].map((name) => ({ ...field, name, content: name }));
    const { template } = converted({ basePdf: base, schemas: [fields] });
    expect(Object.keys(template.sampleData ?? {})).toEqual(['a_b', 'a_b_2', 'a_b_3']);
  });

  test('a field name cannot reach the prototype of the sample data', () => {
    const { template } = converted({ basePdf: base, schemas: [[{ ...field, name: '__proto__' }]] });
    expect(Object.keys(template.sampleData ?? {})).toEqual(['___proto__']);
  });

  test('any field values give a valid template or errors', () => {
    const type = fc.constantFrom(
      ...SAMPLES.flatMap(([, input]) =>
        (input as { schemas: unknown[] }).schemas.flatMap((page) =>
          Object.values(page as object).map((f) => (f as { type: string }).type),
        ),
      ),
      'multiVariableText',
    );
    const keys = fc.constantFrom(
      ...['name', 'content', 'text', 'width', 'height', 'rotate', 'opacity', 'readOnly', 'head'],
      ...['headWidthPercentages', 'fontSize', 'fontColor', 'lineHeight', 'padding', 'color'],
      ...['borderWidth', 'borderColor', 'listStyle', 'group', 'variables', 'headStyles'],
    );
    const text = fc.oneof(
      fc.string(),
      fc.constantFrom('{a}', '[["x"]]', '{"a":"b"}', '#fff', 'data:image/png;base64,AA=='),
    );
    const value = fc.oneof(text, fc.double(), fc.boolean(), fc.jsonValue());
    const fields = fc.array(
      fc
        .tuple(type, fc.dictionary(keys, value))
        .map(([t, extra]) => ({ ...field, ...extra, type: t })),
      { maxLength: 6 },
    );
    fc.assert(
      fc.property(fields, fields, (page, statics) => {
        const result = convertPdfme({
          basePdf: { ...base, staticSchema: statics },
          schemas: [page],
        });
        if (result.ok) expect(validateTemplate(result.template).ok).toBe(true);
        else expect(result.errors.length).toBeGreaterThan(0);
      }),
      { numRuns: 500 },
    );
  });

  test('rejects repeated fields that would multiply past the block limit', () => {
    const input = {
      basePdf: { ...base, staticSchema: Array.from({ length: 1000 }, () => field) },
      schemas: Array.from({ length: 1000 }, () => []),
    };
    expect(quickly(input)).toMatchObject({
      ok: false,
      errors: [{ code: 'convert.pdfme_too_large' }],
    });
  });

  test('leaves out a table that is too large', () => {
    const content = JSON.stringify([
      Array.from({ length: 20_000 }, () => ''),
      ...Array.from({ length: 20_000 }, () => []),
    ]);
    const table = { ...field, type: 'table', readOnly: true, content };
    const result = quickly({ basePdf: base, schemas: [[table]] });
    expect(result).toMatchObject({ ok: true });
    if (result.ok) expect(codes(result)).toContain('convert.pdfme_table_size');
  });

  test.each([
    [
      'expressions',
      [
        { ...field, name: 'a', readOnly: true, content: 'x\n'.repeat(500) },
        { ...field, name: 'b', readOnly: true, content: '{a}'.repeat(30_000) },
      ],
    ],
    [
      'variables',
      [
        {
          ...field,
          type: 'multiVariableText',
          readOnly: true,
          text: '{a}'.repeat(30_000),
          content: JSON.stringify({ a: 'x\n'.repeat(40_000) }),
        },
      ],
    ],
  ])('stops copying repeated %s at a limit', (_name, fields) => {
    const result = quickly({ basePdf: base, schemas: [fields] });
    expect(result.ok).toBe(true);
    if (result.ok) expect(codes(result)).toContain('convert.pdfme_expression');
  });

  test('rejects very long text quickly', () => {
    const content = `{date}${'a\n'.repeat(400_000)}`;
    const result = quickly({ basePdf: base, schemas: [[{ ...field, readOnly: true, content }]] });
    expect(result).toMatchObject({ ok: false, errors: [{ code: 'template.string_length' }] });
  });

  test('renames many colliding names quickly', () => {
    // Distinct names, written in spaces and dots, that all become the same data name.
    const fields = Array.from({ length: 20_000 }, (_, i) => ({
      ...field,
      name: `a${i.toString(2).padStart(15, '0').replaceAll('0', ' ').replaceAll('1', '.')}`,
    }));
    expect(quickly({ basePdf: base, schemas: [fields] })).toMatchObject({ ok: true });
  });

  test('any input at all does not throw', () => {
    fc.assert(
      fc.property(fc.anything(), (input) => {
        expect(() => convertPdfme(input)).not.toThrow();
      }),
    );
  });
});
