import { describe, expect, test } from 'bun:test';
import { concretePath, emptyRecord, type FormField, formFromSchema, labelOf } from './form';
import type { DataSchemaNode } from './schema';
import { validateData } from './validate';

const invoice: DataSchemaNode = {
  type: 'object',
  required: ['number', 'items', 'customer', 'paid'],
  properties: {
    number: { type: 'string', minLength: 1, maxLength: 40, description: 'As printed' },
    dueDate: { type: 'string', format: 'date' },
    notes: { type: 'string' },
    paid: { type: 'boolean' },
    status: { type: 'string', enum: ['draft', 'sent'] },
    discount: { type: ['number', 'null'], minimum: 0 },
    customer: {
      type: 'object',
      required: ['name'],
      properties: { name: { type: 'string' }, vatId: { type: 'string' } },
    },
    items: {
      type: 'array',
      minItems: 1,
      maxItems: 50,
      items: {
        type: 'object',
        required: ['qty'],
        properties: {
          qty: { type: 'integer', minimum: 1 },
          price: { type: 'number', decimals: 2 },
        },
      },
    },
  },
};

const byName = (form: FormField & { kind: 'group' }) =>
  Object.fromEntries(form.fields.map((f) => [f.name, f]));

describe('form from a data schema', () => {
  test('labels from field names', () => {
    expect(labelOf('dueDate')).toBe('Due date');
    expect(labelOf('vat_id')).toBe('Vat id');
    expect(labelOf('')).toBe('Value');
  });

  test('every kind of field, with its rules and paths', () => {
    const form = formFromSchema(invoice);
    const f = byName(form);
    expect(f.number).toMatchObject({
      kind: 'text',
      path: 'number',
      label: 'Number',
      required: true,
      help: 'As printed',
      maxLength: 40,
      multiline: false,
    });
    expect(f.dueDate).toMatchObject({ kind: 'text', format: 'date', required: false });
    expect(f.notes).toMatchObject({ kind: 'text', multiline: true });
    expect(f.paid).toMatchObject({ kind: 'boolean', required: true });
    expect(f.status).toMatchObject({ kind: 'choice', options: ['draft', 'sent'] });
    expect(f.discount).toMatchObject({ kind: 'number', required: false, minimum: 0 });
    expect(f.customer).toMatchObject({ kind: 'group', path: 'customer' });
    const items = f.items as Extract<FormField, { kind: 'list' }>;
    expect(items).toMatchObject({ kind: 'list', minItems: 1, maxItems: 50 });
    expect(items.item).toMatchObject({ kind: 'group', path: 'items[]' });
    expect((items.item as Extract<FormField, { kind: 'group' }>).fields[0]).toMatchObject({
      kind: 'number',
      path: 'items[].qty',
      integer: true,
      required: true,
    });
  });

  test('fields follow the required list, then the optional ones', () => {
    const form = formFromSchema({
      type: 'object',
      required: ['number', 'date'],
      properties: {
        address: { type: 'string' },
        date: { type: 'string' },
        number: { type: 'string' },
      },
    });
    expect(form.fields.map((f) => f.name)).toEqual(['number', 'date', 'address']);
    expect(form.fields[2]).toMatchObject({ multiline: true });
    expect(form.fields[0]).toMatchObject({ multiline: false });
  });

  test('a new record has what is required to start, and the check names what is missing', () => {
    const record = emptyRecord(formFromSchema(invoice));
    expect(record).toEqual({ paid: false, customer: { vatId: '' }, items: [{}], notes: '' });
    const paths = validateData(invoice, record).errors.map((e) => e.path);
    expect(paths.sort()).toEqual(['customer.name', 'items[0].qty', 'number']);
  });

  test('no schema is an empty form; paths take indexes', () => {
    expect(formFromSchema(undefined).fields).toEqual([]);
    expect(concretePath('orders[].items[].qty', [2, 5])).toBe('orders[2].items[5].qty');
  });
});
