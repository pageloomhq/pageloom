import { describe, expect, test } from 'bun:test';
import fc from 'fast-check';
import { compareDataSchemas } from './compare';
import type { DataSchemaNode } from './schema';
import { validateData } from './validate';

const base: DataSchemaNode = {
  type: 'object',
  required: ['number', 'items'],
  properties: {
    number: { type: 'string', maxLength: 12 },
    note: { type: 'string' },
    currency: { enum: ['EUR', 'USD'] },
    total: { type: 'number', minimum: 0 },
    items: {
      type: 'array',
      maxItems: 5,
      items: { type: 'object', required: ['sku'], properties: { sku: { type: 'string' } } },
    },
  },
};

const clone = (node: DataSchemaNode): DataSchemaNode => structuredClone(node);
const codes = (before?: DataSchemaNode, after?: DataSchemaNode) =>
  compareDataSchemas(before, after).map(
    ({ code, path, breaking }) => `${code} ${path} ${breaking}`,
  );

describe('compareDataSchemas', () => {
  test('same schema has no changes', () => {
    expect(compareDataSchemas(base, clone(base))).toEqual([]);
    expect(compareDataSchemas(undefined, undefined)).toEqual([]);
  });

  test('adding a schema breaks, removing one does not', () => {
    expect(codes(undefined, base)).toEqual(['schema.added  true']);
    expect(codes(base, undefined)).toEqual(['schema.removed  false']);
  });

  test('fields added, removed, required and optional', () => {
    const after = clone(base);
    after.properties = { ...after.properties, due: { type: 'string', format: 'date' } };
    after.properties.vat = { type: 'number' };
    after.required = ['number', 'due', 'note'];
    delete after.properties.total;
    expect(codes(base, after)).toEqual([
      'field.required note true',
      'field.removed total false',
      'field.optional items false',
      'field.added due true',
      'field.added vat false',
    ]);
  });

  test('types: narrowing breaks, widening does not; integer sits inside number', () => {
    const narrow = clone(base);
    (narrow.properties as Record<string, DataSchemaNode>).total = { type: 'integer', minimum: 0 };
    expect(codes(base, narrow)).toEqual(['field.type total true']);
    expect(codes(narrow, base)).toEqual(['field.type total false']);
    const nullable = clone(base);
    (nullable.properties as Record<string, DataSchemaNode>).note = { type: ['string', 'null'] };
    expect(codes(base, nullable)).toEqual(['field.type note false']);
  });

  test('limits, formats, values and uniqueness', () => {
    const after = clone(base);
    const props = after.properties as Record<string, DataSchemaNode>;
    props.number = { type: 'string', maxLength: 10, minLength: 2 };
    props.note = { type: 'string', format: 'email' };
    props.currency = { enum: ['EUR', 'INR'] };
    props.total = { type: 'number' };
    props.items = { ...(props.items as DataSchemaNode), maxItems: 8, uniqueBy: 'sku' };
    expect(codes(base, after)).toEqual([
      'field.limit number true',
      'field.limit number true',
      'field.format note true',
      'field.values currency true',
      'field.limit total false',
      'field.limit items false',
      'field.unique items true',
    ]);
    const messages = compareDataSchemas(base, after).map((change) => change.message);
    expect(messages).toContain('"currency" no longer allows "USD" and now also allows "INR".');
    expect(messages).toContain(`"number"'s longest length changed from 12 to 10.`);
  });

  test('array items are compared under name[]', () => {
    const after = clone(base);
    const items = (after.properties as Record<string, DataSchemaNode>).items as DataSchemaNode;
    items.items = {
      type: 'object',
      required: ['sku', 'qty'],
      properties: { sku: { type: 'string' }, qty: { type: 'integer' } },
    };
    expect(codes(base, after)).toEqual(['field.added items[].qty true']);
  });

  // The promise behind `breaking: false`: data the old schema accepted, the new one accepts too.
  test('non-breaking changes keep accepted data valid', () => {
    const relax = (node: DataSchemaNode): DataSchemaNode => {
      const out = clone(node);
      delete out.maxLength;
      delete out.minimum;
      delete out.format;
      delete out.enum;
      if (out.properties) {
        out.properties = Object.fromEntries(
          Object.entries(out.properties).map(([k, v]) => [k, relax(v)]),
        );
        out.properties.extra = { type: 'string' };
      }
      if (out.items) out.items = relax(out.items);
      out.required = (out.required ?? []).slice(1);
      return out;
    };
    const after = relax(base);
    expect(compareDataSchemas(base, after).every((change) => !change.breaking)).toBe(true);
    fc.assert(
      fc.property(
        fc.record({
          number: fc.string({ maxLength: 12 }),
          currency: fc.constantFrom('EUR', 'USD'),
          total: fc.double({ min: 0, max: 1e6, noNaN: true }),
          items: fc.array(fc.record({ sku: fc.string() }), { maxLength: 5 }),
        }),
        (data) => {
          if (!validateData(base, data).ok) return;
          expect(validateData(after, data).ok).toBe(true);
        },
      ),
    );
  });
});
