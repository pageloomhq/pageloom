import { describe, expect, test } from 'bun:test';
import { insertField, setRunMarks } from '../commands/inline';
import { lintTemplate } from '../lint/linter';
import { validateTemplate } from '../model/validate';
import { loadTemplate, saveTemplate } from '../serialize/load';
import * as build from '.';

const { column, field, paragraph, row, section, stack, template } = build;

function buildInvoice() {
  const money = { type: 'currency', currency: 'EUR' } as const;
  return template(
    [
      section(
        [
          row(
            [
              build.heading(1, ['Invoice ', field('invoice.number')]),
              build.image({ kind: 'asset', assetId: 'ast_logo' }, { alt: 'Logo' }),
            ],
            { gap: 12, widths: ['fill', 80] },
          ),
          build.block({ t: 'address', binding: 'customer.address', lines: 'auto' }),
          build.keyValue([['Date', [field('invoice.date', { format: 'date' })]]]),
          build.table(
            [
              column('Item', { path: 'description' }),
              column('Qty', { path: 'quantity', format: 'integer', align: 'end', width: 40 }),
              column('Amount', {
                path: 'amount',
                format: money,
                align: 'end',
                width: 90,
                footer: [field('total', { format: money })],
              }),
            ],
            { binding: 'items' },
          ),
          stack([
            paragraph(['Total due: ', field('total', { format: money })], { style: 'Total' }),
          ]),
        ],
        {
          footer: {
            default: [
              paragraph(['Page ', build.pageNumber(), ' of ', build.pageCount()], {
                paragraph: { align: 'center' },
              }),
            ],
          },
        },
      ),
    ],
    {
      fonts: [{ id: 'f1', family: 'Inter', source: 'google' }],
      styles: { Body: { font: 'f1', size: 10 }, Total: { bold: true, align: 'end' } },
      computed: { total: 'sum(items, amount)' },
      sampleData: {
        invoice: { number: 'INV-1', date: '2026-12-01' },
        items: [{ description: 'Paper', quantity: 2, amount: 9.5 }],
      },
    },
  );
}

describe('builder', () => {
  const invoice = buildInvoice();

  test('an invoice built in code validates and lints clean', () => {
    expect(validateTemplate(invoice)).toMatchObject({ ok: true });
    expect(lintTemplate(invoice)).toEqual([]);
  });

  test('round-trips through save and load', () => {
    const saved = saveTemplate(invoice);
    if (!saved.ok) throw new Error('not saved');
    expect(loadTemplate(saved.json)).toEqual({ ok: true, template: invoice });
  });

  test('builds identical bytes twice', () => {
    expect(JSON.stringify(buildInvoice())).toBe(JSON.stringify(invoice));
  });

  test('numbers blocks in document order, outer blocks first', () => {
    const built = template([section([stack([paragraph('a'), paragraph('b')]), paragraph('c')])]);
    expect(built.sections[0]).toMatchObject({
      id: 's1',
      body: [{ id: 'b1', children: [{ id: 'b2' }, { id: 'b3' }] }, { id: 'b4' }],
    });
  });

  test('keeps given IDs and numbers around them', () => {
    const built = template(
      [section([paragraph('a'), paragraph('b', { id: 'b1' })]), section([], { id: 's1' })],
      { components: { props: [paragraph('c')] } },
    );
    expect(built.sections.map((s) => s.id)).toEqual(['s2', 's1']);
    expect(built.sections[0]?.body.map((b) => b.id)).toEqual(['b2', 'b1']);
    expect(built.components?.props?.[0]?.id).toBe('b3');
  });

  test('gives a block used twice two IDs and leaves free JSON alone', () => {
    const shared = paragraph('a', { meta: { t: 'note', id: '' } });
    const built = template([section([shared, shared])], { sampleData: { t: 'x', id: '' } });
    expect(built.sections[0]?.body.map((b) => b.id)).toEqual(['b1', 'b2']);
    expect(built.sections[0]?.body[0]?.meta).toEqual({ t: 'note', id: '' });
    expect(built.sampleData).toEqual({ t: 'x', id: '' });
    expect(shared.id).toBe('');
  });

  test('rejects invalid and unresolved templates', () => {
    const unknownStyle = () => template([section([paragraph('a', { style: 'Nope' })])]);
    expect(unknownStyle).toThrow(build.BuilderError);
    expect(() => template([section([build.grid(0, [])])])).toThrow(build.BuilderError);
    const repeated = [paragraph('a', { id: 'x' }), paragraph('b', { id: 'x' })];
    expect(() => template([section(repeated)])).toThrow(build.BuilderError);
  });

  test('can be edited with commands', () => {
    const footer = invoice.sections[0]?.footer?.default?.[0]?.id as string;
    const target = { block: footer };
    const marked = setRunMarks(insertField(invoice, { target, at: 0, path: 'invoice.number' }), {
      target,
      from: 0,
      to: 1,
      marks: { bold: true },
    });
    expect(validateTemplate(marked)).toMatchObject({ ok: true });
  });
});
