import { describe, expect, test } from 'bun:test';
import { validateTemplate } from '../model/validate';
import { checkDataSchema, type DataSchemaNode } from './schema';
import { MOST_DATA_ERRORS, validateData } from './validate';

const invoice: DataSchemaNode = {
  type: 'object',
  required: ['number', 'customer', 'items'],
  properties: {
    number: { type: 'string', minLength: 3, maxLength: 12 },
    issued: { type: 'string', format: 'date' },
    customer: {
      type: 'object',
      required: ['name'],
      properties: { name: { type: 'string' }, email: { type: 'string', format: 'email' } },
    },
    currency: { enum: ['EUR', 'INR', 'USD'] },
    discount: { type: ['number', 'null'], minimum: 0, maximum: 100 },
    items: {
      type: 'array',
      minItems: 1,
      maxItems: 3,
      uniqueBy: 'sku',
      items: {
        type: 'object',
        required: ['sku', 'qty'],
        properties: {
          sku: { type: 'string' },
          qty: { type: 'integer', minimum: 1, message: 'qty must be at least 1' },
          price: { type: 'number', decimals: 2 },
        },
      },
    },
  },
};

const codes = (data: unknown) => validateData(invoice, data).errors.map((e) => [e.path, e.code]);

describe('validateData', () => {
  test('accepts data that follows every rule', () => {
    const result = validateData(invoice, {
      number: 'INV-1',
      issued: '2026-02-28',
      customer: { name: 'Asha', email: 'asha@example.com' },
      currency: 'INR',
      discount: null,
      items: [{ sku: 'A', qty: 2, price: 9.99 }],
    });
    expect(result).toEqual({ ok: true, errors: [] });
  });

  test('lists every problem at once, with paths', () => {
    expect(
      codes({
        number: 'X',
        issued: '2026-02-30',
        customer: { email: 'not an email' },
        currency: 'GBP',
        discount: 120,
        items: [
          { sku: 'A', qty: 0, price: 1.005 },
          { sku: 'A', qty: 1.5 },
          { qty: 1 },
          { sku: 'C', qty: 1 },
        ],
      }),
    ).toEqual([
      ['number', 'data.length'],
      ['issued', 'data.format'],
      ['customer.name', 'data.required'],
      ['customer.email', 'data.format'],
      ['currency', 'data.allowed'],
      ['discount', 'data.range'],
      ['items', 'data.count'],
      ['items[1].sku', 'data.unique'],
      ['items[0].qty', 'data.range'],
      ['items[0].price', 'data.decimals'],
      ['items[1].qty', 'data.type'],
      ['items[2].sku', 'data.required'],
    ]);
  });

  test('uses the rule message when given, and the stage data', () => {
    const [error] = validateData(invoice.properties?.items?.items, { sku: 'A', qty: 0 }).errors;
    expect(error).toMatchObject({
      code: 'data.range',
      message: 'qty must be at least 1',
      path: 'qty',
      stage: 'data',
    });
  });

  test('names a missing top-level value and a wrong root', () => {
    expect(codes({})).toEqual([
      ['number', 'data.required'],
      ['customer', 'data.required'],
      ['items', 'data.required'],
    ]);
    expect(codes([])).toEqual([['$', 'data.type']]);
  });

  test('quotes property names that are not plain', () => {
    const schema: DataSchemaNode = { type: 'object', required: ['first name'] };
    expect(validateData(schema, {}).errors[0]?.path).toBe('["first name"]');
  });

  test(`stops listing after ${MOST_DATA_ERRORS} problems`, () => {
    const schema: DataSchemaNode = { type: 'array', items: { type: 'string' } };
    const { errors } = validateData(
      schema,
      Array.from({ length: 150 }, () => 1),
    );
    expect(errors).toHaveLength(MOST_DATA_ERRORS + 1);
    expect(errors.at(-1)?.code).toBe('data.limit');
  });

  test('checks dates and times for real', () => {
    const schema: DataSchemaNode = { type: 'string', format: 'date-time' };
    expect(validateData(schema, '2026-03-31T09:30:00Z').ok).toBe(true);
    expect(validateData(schema, '2026-03-31T09:30:00+05:30').ok).toBe(true);
    expect(validateData(schema, '2026-02-30T09:30:00Z').ok).toBe(false);
    expect(validateData(schema, '2026-03-31 09:30').ok).toBe(false);
  });

  test('checks nothing without a schema', () => {
    expect(validateData(undefined, { anything: 1 }).ok).toBe(true);
    expect(validateData({}, 42).ok).toBe(true);
  });
});

describe('checkDataSchema', () => {
  test('accepts a valid schema, and keywords of other tools it ignores', () => {
    expect(checkDataSchema(invoice)).toEqual([]);
    expect(checkDataSchema({ $schema: 'x', title: 'T', additionalProperties: false })).toEqual([]);
  });

  test('refuses rules it does not know, so none is skipped', () => {
    const errors = checkDataSchema({
      type: 'text',
      patternFlags: 'i',
      properties: { qty: { minimum: 'one' } },
      items: [],
    });
    expect(errors.map((e) => e.path)).toEqual([
      'dataSchema.patternFlags',
      'dataSchema.type',
      'dataSchema.properties.qty.minimum',
      'dataSchema.items',
    ]);
    expect(errors.every((e) => e.code === 'template.data_schema')).toBe(true);
  });

  test('is part of validating a template', () => {
    const base = { formatVersion: 2, sections: [] };
    expect(validateTemplate({ ...base, dataSchema: invoice }).ok).toBe(true);
    const result = validateTemplate({ ...base, dataSchema: { maxLength: -1 } });
    expect(result.ok).toBe(false);
  });
});

describe('formula formats (adr/0147)', () => {
  const paper: DataSchemaNode = {
    type: 'object',
    properties: {
      questions: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            formula: { type: 'string', format: 'latex' },
            reaction: { type: 'string', format: 'latex-chem' },
          },
        },
      },
    },
  };

  test('LaTeX and chemistry are read, with every problem and its position', () => {
    expect(
      validateData(paper, {
        questions: [{ formula: '\\frac{x^2-1}{x+1}', reaction: '2H2 + O2 -> 2H2O' }],
      }).errors,
    ).toEqual([]);
    const { errors } = validateData(paper, {
      questions: [{ formula: '\\fracc{1}' }, { formula: 'x', reaction: 'H2O}' }],
    });
    expect(errors.map((e) => [e.path, e.code, e.details?.format])).toEqual([
      ['questions[0].formula', 'data.format', 'latex'],
      ['questions[1].reaction', 'data.format', 'latex-chem'],
    ]);
    expect(typeof errors[0]?.details?.position).toBe('number');
  });
});
