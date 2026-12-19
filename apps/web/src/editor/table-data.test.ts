import { describe, expect, test } from 'bun:test';
import { type Block, newTable, type TemplateDocument } from '@pageloom/core';
import { bindTable, conditionProblem, listPaths } from './table-data';

type Table = Extract<Block, { t: 'table' }>;

const doc = (): TemplateDocument => ({
  formatVersion: 2,
  fonts: [{ id: 'body', family: 'Noto Sans', source: 'builtin' }],
  dataSchema: {
    type: 'object',
    properties: {
      order: {
        type: 'object',
        properties: {
          lines: {
            type: 'array',
            items: { type: 'object', properties: { sku: { type: 'string' } } },
          },
        },
      },
    },
  },
  sampleData: {
    items: [{ name: 'Pen', qty: 2, price: 3, sales: [1, 2] }],
    order: { lines: [{ sku: 'A1', qty: 1 }] },
    tags: ['x'],
  },
  sections: [
    {
      id: 's',
      page: { size: 'A4', margins: { top: 36, right: 36, bottom: 36, left: 36 } },
      body: [newTable('t', 3, 2) as Block],
    },
  ],
});
const table = (t: TemplateDocument) => t.sections[0]?.body[0] as Table;

describe('table data', () => {
  test('lists come from the schema and the sample data, with their item fields', () => {
    expect(listPaths(doc())).toEqual([
      { path: 'items', keys: ['name', 'qty', 'price', 'sales'], arrays: ['sales'] },
      { path: 'order.lines', keys: ['sku', 'qty'], arrays: [] },
      { path: 'tags', keys: [], arrays: [] },
    ]);
  });

  test('binding keeps header text and matches fields by name', () => {
    const t = doc();
    const header = table(t).rows?.[0]?.[1]?.blocks[0];
    if (header && 'runs' in header) header.runs = [{ r: 'text', text: 'Name' }];
    const items = listPaths(t)[0];
    if (!items) throw new Error('no list');
    const bound = table(bindTable(t, 't', items));
    expect(bound.binding).toBe('items');
    expect(bound.rows).toBeUndefined();
    expect(bound.columns.map((c) => c.path)).toEqual(['qty', 'name']);
    expect(bound.columns[1]?.header).toEqual([{ r: 'text', text: 'Name' }]);
    expect(bound.columns[0]?.header).toEqual([{ r: 'text', text: 'qty' }]);
  });

  test('conditions are checked by the parser', () => {
    expect(conditionProblem('qty > 10')).toBeNull();
    expect(conditionProblem('qty != null')).toBeNull();
    expect(conditionProblem('')).toContain('Write a condition');
    expect(conditionProblem('qty >')).not.toBeNull();
  });
});
