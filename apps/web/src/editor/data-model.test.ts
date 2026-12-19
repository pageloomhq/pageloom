import { describe, expect, test } from 'bun:test';
import type { DataSchemaNode, TemplateDocument } from '@pageloom/core';
import {
  calculationValues,
  changeKind,
  freshName,
  freshSetId,
  isRequired,
  kindOf,
  nodeAt,
  previewData,
  removeField,
  renameField,
  schemaFromSample,
  setField,
  setRequired,
} from './data-model';

const sample = {
  customer: { name: 'Ada' },
  qty: 2,
  lines: [
    { sku: 'A', price: 2.5 },
    { sku: 'B', note: 'x' },
  ],
  tags: ['a'],
};

describe('data schema tree', () => {
  test('a schema made from the sample data', () => {
    const schema = schemaFromSample(sample);
    expect(kindOf(nodeAt(schema, ['lines']) as DataSchemaNode)).toBe('array');
    expect(Object.keys(nodeAt(schema, ['lines'])?.items?.properties ?? {})).toEqual([
      'sku',
      'price',
      'note',
    ]);
    expect(nodeAt(schema, ['lines', 'price'])?.type).toBe('number');
    expect(nodeAt(schema, ['qty'])?.type).toBe('integer');
    expect(kindOf(nodeAt(schema, ['tags']) as DataSchemaNode)).toBe('list');
  });

  test('fields are added, required, renamed and removed in place, also inside lists', () => {
    let schema = schemaFromSample(sample);
    schema = setRequired(schema, ['lines', 'sku'], true);
    expect(schema.properties?.lines?.items?.required).toEqual(['sku']);
    expect(isRequired(schema, ['lines', 'sku'])).toBe(true);
    schema = renameField(schema, ['lines', 'sku'], 'code');
    expect(Object.keys(schema.properties?.lines?.items?.properties ?? {})).toEqual([
      'code',
      'price',
      'note',
    ]);
    expect(schema.properties?.lines?.items?.required).toEqual(['code']);
    expect(renameField(schema, ['lines', 'code'], 'price')).toEqual(schema);
    schema = removeField(schema, ['lines', 'code']);
    expect(schema.properties?.lines?.items?.required).toBeUndefined();
    schema = setField(
      schema,
      ['customer', freshName(nodeAt(schema, ['customer']) as DataSchemaNode)],
      { type: 'string' },
    );
    expect(Object.keys(schema.properties?.customer?.properties ?? {})).toEqual(['name', 'field']);
  });

  test('changing a kind keeps the fields a group holds and drops other rules', () => {
    expect(changeKind({ type: 'object', properties: { a: { type: 'string' } } }, 'array')).toEqual({
      type: 'array',
      items: { type: 'object', properties: { a: { type: 'string' } } },
    });
    expect(changeKind({ type: 'string', maxLength: 3, message: 'm' }, 'integer')).toEqual({
      type: 'integer',
      message: 'm',
    });
  });
});

test('calculations show their values on the sample data, or why not', () => {
  const template = {
    formatVersion: 2,
    sections: [],
    sampleData: { qty: 2, lines: [{ price: 2.5 }, { price: 0 }] },
    computed: { total: 'sum(lines, price) * qty', broken: 'nothing.here + 1', double: 'total * 2' },
  } as unknown as TemplateDocument;
  const values = calculationValues(template);
  expect(values.get('total')).toEqual({ value: '5' });
  expect(values.get('double')).toEqual({ value: '10' });
  expect(values.get('broken')).toHaveProperty('problem');
});

test('the preview shows the chosen set, else the default sample; new set ids are free', () => {
  const template = {
    formatVersion: 2,
    sections: [],
    sampleData: { qty: 1 },
    sampleSets: [{ id: 'set1', name: 'Big', data: { qty: 300 } }],
  } as unknown as TemplateDocument;
  expect(previewData(template, 'set1')).toEqual({ qty: 300 });
  expect(previewData(template, null)).toEqual({ qty: 1 });
  expect(previewData(template, 'gone')).toEqual({ qty: 1 });
  expect(freshSetId(template)).toBe('set2');
});
