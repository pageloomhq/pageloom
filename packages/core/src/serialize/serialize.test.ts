import { describe, expect, test } from 'bun:test';
import fc from 'fast-check';
import { LIMITS } from '../model/limits';
import { templates } from '../model/testing/arbitraries';
import { fullTemplate, invoice, withBlocks } from '../model/testing/fixtures';
import type { Run, TemplateDocument } from '../model/types';
import { validateTemplate } from '../model/validate';
import { canonicalTemplate } from './canonical';
import { hashTemplate } from './hash';
import { loadTemplate, saveTemplate } from './load';

const RUNS = { numRuns: 300 };

function save(template: unknown): string {
  const result = saveTemplate(template);
  if (!result.ok) throw new Error(JSON.stringify(result.errors.slice(0, 3)));
  return result.json;
}

function load(json: string): TemplateDocument {
  const result = loadTemplate(json);
  if (!result.ok) throw new Error(JSON.stringify(result.errors.slice(0, 3)));
  return result.template;
}

/** The same JSON with every object's keys in reverse order. */
function reversed(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(reversed);
  if (typeof value !== 'object' || value === null) return value;
  return Object.fromEntries(
    Object.entries(value)
      .reverse()
      .map(([key, child]) => [key, reversed(child)]),
  );
}

function canonicalBlock(block: object): Record<string, unknown> {
  const template = withBlocks([block]) as unknown as TemplateDocument;
  expect(validateTemplate(template).ok).toBe(true);
  return canonicalTemplate(template).sections[0]?.body[0] as unknown as Record<string, unknown>;
}

const paragraph = (runs: Run[], more: object = {}) => ({ id: 'b1', t: 'paragraph', runs, ...more });
const textRun = (text: string, more: object = {}) => ({ r: 'text' as const, text, ...more });

describe('round trips', () => {
  test('generated templates are valid', () => {
    fc.assert(
      fc.property(templates, (template) => {
        const result = validateTemplate(template);
        expect(result.ok ? [] : result.errors).toEqual([]);
      }),
      RUNS,
    );
  });

  test('load(save(t)) is the canonical form of t', () => {
    fc.assert(
      fc.property(templates, (template) => {
        expect(load(save(template))).toStrictEqual(canonicalTemplate(template));
      }),
      RUNS,
    );
  });

  test('saving twice gives identical bytes', () => {
    fc.assert(
      fc.property(templates, (template) => {
        const json = save(template);
        expect(save(load(json))).toBe(json);
      }),
      RUNS,
    );
  });

  test('canonical form is valid, stable and leaves the input alone', () => {
    fc.assert(
      fc.property(templates, (template) => {
        const before = JSON.stringify(template);
        const once = canonicalTemplate(template);
        expect(JSON.stringify(template)).toBe(before);
        expect(validateTemplate(once).ok).toBe(true);
        expect(canonicalTemplate(once)).toStrictEqual(once);
      }),
      RUNS,
    );
  });

  test('input key order changes neither the bytes nor the hash', async () => {
    await fc.assert(
      fc.asyncProperty(templates, async (template) => {
        const other = reversed(template) as TemplateDocument;
        expect(save(other)).toBe(save(template));
        expect(await hashTemplate(other)).toBe(await hashTemplate(template));
      }),
      RUNS,
    );
  });

  test.each([invoice, fullTemplate])('fixtures round-trip', (template) => {
    const json = save(template);
    expect(save(load(json))).toBe(json);
  });
});

describe('canonical form', () => {
  test('exact bytes', () => {
    const template = {
      sampleData: { b: 1.23456, a: -0 },
      styles: {},
      sections: [
        {
          body: [
            {
              'x-b': 1,
              runs: [textRun('Hi ', { marks: {} }), textRun('there')],
              'x-a': 2,
              t: 'paragraph',
              id: 'b1',
            },
          ],
          numbering: 'document',
          page: {
            margins: { left: 1.005, bottom: 0.004, right: 2.999, top: 56.6929 },
            orientation: 'portrait',
            size: 'A4',
          },
          id: 's1',
        },
      ],
      formatVersion: 2,
    };
    expect(JSON.stringify(canonicalTemplate(template as unknown as TemplateDocument))).toBe(
      '{"formatVersion":2,"sections":[{"id":"s1","page":{"size":"A4","margins":' +
        '{"top":56.69,"right":3,"bottom":0,"left":1}},"body":[{"id":"b1","t":"paragraph",' +
        '"runs":[{"r":"text","text":"Hi there"}],"x-a":2,"x-b":1}]}],' +
        '"sampleData":{"a":0,"b":1.23456}}',
    );
  });

  test('omits table defaults and keeps other values', () => {
    const table = {
      id: 'b1',
      t: 'table',
      headerRows: 1,
      repeatHeaderRows: false,
      footer: 'lastPage',
      minRowsTop: 2,
      minRowsBottom: 3,
      columns: [{ width: 'fill' }, { width: '012.50%' }],
    };
    expect(canonicalBlock(table)).toEqual({
      id: 'b1',
      t: 'table',
      columns: [{}, { width: '12.5%' }],
      repeatHeaderRows: false,
      minRowsBottom: 3,
    });
  });

  test('keeps values that override a style', () => {
    const block = paragraph([textRun('a', { marks: { bold: false } })], {
      orphans: 2,
      keepWithNext: false,
      paragraph: { align: 'start' },
    });
    expect(canonicalBlock(block)).toMatchObject({
      runs: [{ marks: { bold: false } }],
      orphans: 2,
      keepWithNext: false,
      paragraph: { align: 'start' },
    });
  });

  test('omits empty paragraph formatting', () => {
    expect(canonicalBlock(paragraph([], { paragraph: {} }))).not.toHaveProperty('paragraph');
  });

  test('omits containers that mean nothing when empty', () => {
    const block = paragraph([], { paragraph: { indent: {} }, styleWhen: [], effects: [] });
    expect(canonicalBlock(block)).toEqual({ id: 'b1', t: 'paragraph', runs: [] });
  });

  test('keeps empty values that override a style', () => {
    const block = paragraph([], { paragraph: { tabStops: [] } });
    expect(canonicalBlock(block)).toMatchObject({ paragraph: { tabStops: [] } });
  });

  test('omits an object default whatever its key order', () => {
    const image = {
      id: 'b1',
      t: 'image',
      source: { kind: 'asset', assetId: 'a' },
      align: { y: 'center', x: 'center' },
    };
    expect(canonicalBlock(image)).not.toHaveProperty('align');
  });

  test('rounds lengths but not other numbers', () => {
    const image = {
      id: 'b1',
      t: 'image',
      source: { kind: 'asset', assetId: 'a' },
      cornerRadius: 1.239,
      opacity: 0.125,
    };
    expect(canonicalBlock(image)).toMatchObject({ cornerRadius: 1.24, opacity: 0.125 });
  });

  test('a positive length never rounds to zero', () => {
    const block = paragraph([textRun('a', { marks: { size: 0.001 } })]);
    expect(canonicalBlock(block)).toMatchObject({ runs: [{ marks: { size: 0.01 } }] });
  });

  test('lowercases colours and shortens bare formats', () => {
    const block = paragraph([
      { r: 'field', path: 'a', format: { type: 'date' }, marks: { color: '#AABBCC' } },
    ]);
    expect(canonicalBlock(block)).toMatchObject({
      runs: [{ format: 'date', marks: { color: '#aabbcc' } }],
    });
  });

  test('merges only identical text runs', () => {
    const bold = { marks: { bold: true } };
    const runs = [
      textRun('a', bold),
      textRun('b', bold),
      textRun('c'),
      textRun('d', { 'x-id': 1 }),
      textRun('e', { 'x-id': 1 }),
      textRun('f', { 'x-id': 2 }),
    ];
    expect(canonicalBlock(paragraph(runs)).runs).toEqual([
      textRun('ab', bold),
      textRun('c'),
      textRun('de', { 'x-id': 1 }),
      textRun('f', { 'x-id': 2 }),
    ]);
  });

  test('does not merge past the string limit', () => {
    const half = 'a'.repeat(LIMITS.stringLength / 2 + 1);
    const block = canonicalBlock(paragraph([textRun(half), textRun(half)]));
    expect(block.runs).toHaveLength(2);
  });

  test('keeps a __proto__ key in free JSON', () => {
    const json = save({ ...invoice, sampleData: JSON.parse('{"__proto__":{"a":1}}') });
    expect(json).toContain('"__proto__"');
    expect(save(load(json))).toBe(json);
  });
});

describe('load and save', () => {
  test.each(['', '{', 'undefined'])('rejects %p', (json) => {
    const result = loadTemplate(json);
    expect(result.ok ? [] : result.errors.map((e) => e.code)).toEqual(['template.not_json']);
  });

  test('return validation errors', () => {
    expect(loadTemplate('{"formatVersion":1}').ok).toBe(false);
    expect(saveTemplate({ formatVersion: 2 }).ok).toBe(false);
  });
});

describe('content hash', () => {
  test('is SHA-256 in hex', async () => {
    const minimal: TemplateDocument = { formatVersion: 2, sections: [] };
    const bytes = '{"formatVersion":2,"sections":[]}';
    const expected = new Bun.CryptoHasher('sha256').update(bytes).digest('hex');
    expect(await hashTemplate(minimal)).toBe(expected);
  });

  test('ignores differences the canonical form removes', async () => {
    const same = { ...invoice, components: {}, meta: {} };
    expect(await hashTemplate(same)).toBe(await hashTemplate(invoice));
  });

  test('changes with the content', async () => {
    const other = { ...invoice, computed: { total: '1' } };
    expect(await hashTemplate(other)).not.toBe(await hashTemplate(invoice));
  });
});
