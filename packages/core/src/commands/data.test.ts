import { describe, expect, test } from 'bun:test';
import type { TemplateDocument } from '../model/types';
import { calculationProblem, setTemplateData } from './data';

const doc = (): TemplateDocument => ({
  formatVersion: 2,
  fonts: [{ id: 'body', family: 'Noto Sans', source: 'builtin' }],
  sections: [
    {
      id: 's',
      page: { size: 'A4', margins: { top: 36, right: 36, bottom: 36, left: 36 } },
      body: [],
    },
  ],
});

describe('template data settings', () => {
  test('sets and removes the schema, sample data and calculations', () => {
    let t = setTemplateData(doc(), {
      dataSchema: { type: 'object', properties: { qty: { type: 'integer', minimum: 1 } } },
      sampleData: { qty: 2 },
      computed: { total: 'qty * 2' },
    });
    expect(t.computed).toEqual({ total: 'qty * 2' });
    expect(t.sampleData).toEqual({ qty: 2 });
    t = setTemplateData(t, { dataSchema: null, sampleData: null, computed: {} });
    expect('dataSchema' in t || 'sampleData' in t || 'computed' in t).toBe(false);
  });

  test('refuses what the API would refuse', () => {
    expect(() => setTemplateData(doc(), { dataSchema: { type: 'nope' } as never })).toThrow();
    expect(() => setTemplateData(doc(), { sampleData: [] as never })).toThrow();
    expect(() => setTemplateData(doc(), { computed: { '1x': 'a' } })).toThrow();
    expect(() => setTemplateData(doc(), { computed: { x: 'a +' } })).toThrow();
    expect(calculationProblem('grand_total', 'subtotal + tax')).toBeNull();
  });
});
