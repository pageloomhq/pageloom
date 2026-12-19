import { describe, expect, test } from 'bun:test';
import type { TemplateDocument } from '../model/types';
import { validateTemplate } from '../model/validate';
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

  test('named sample sets: unique ids, a name, object data; valid in the template', () => {
    const sets = [
      { id: 'short', name: 'Short', data: { qty: 1 } },
      { id: 'long', name: 'Long', data: { qty: 900 } },
    ];
    const t = setTemplateData(doc(), { sampleSets: sets });
    expect(t.sampleSets).toEqual(sets);
    expect(validateTemplate(t).ok).toBe(true);
    expect(() => setTemplateData(doc(), { sampleSets: [sets[0], sets[0]] as never })).toThrow();
    expect(() =>
      setTemplateData(doc(), { sampleSets: [{ id: 'x y', name: 'n', data: {} }] }),
    ).toThrow();
    expect(() =>
      setTemplateData(doc(), { sampleSets: [{ id: 'a', name: ' ', data: {} }] }),
    ).toThrow();
    expect('sampleSets' in setTemplateData(t, { sampleSets: [] })).toBe(false);
  });
});
