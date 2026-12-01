import { describe, expect, test } from 'bun:test';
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
    // The buttons of a radio group share the group's value.
    expect(result.template.sampleData?.answer).toBe('no');
    expect(codes(result)).toContain('convert.pdfme_unknown_type');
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

  const quickly = (input: unknown) => {
    const start = performance.now();
    const result = convertPdfme(input);
    expect(performance.now() - start).toBeLessThan(2000);
    return result;
  };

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
    if (result.ok) expect(codes(result)).toContain('convert.pdfme_expression');
    else expect(result.errors.length).toBeGreaterThan(0);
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
