import { describe, expect, test } from 'bun:test';
import published from '../../schema/template-v2.schema.json';
import { LIMITS, MAX_ERRORS } from './limits';
import { KEYWORDS, type Schema } from './schema/check';
import { templateSchema } from './schema/document';
import { PATTERN_CHECKS, PATTERNS } from './schema/patterns';
import { fullTemplate, invoice, withBlocks } from './testing/fixtures';
import { validateTemplate } from './validate';

function errorsOf(input: unknown) {
  const result = validateTemplate(input);
  return result.ok ? [] : result.errors.map(({ code, path }) => ({ code, path }));
}

const paragraph = (id: string) => ({ id, t: 'paragraph', runs: [] });

describe('valid templates', () => {
  test('the design example passes', () => {
    expect(errorsOf(invoice)).toEqual([]);
  });

  test('a template using every block and run type passes', () => {
    expect(errorsOf(fullTemplate)).toEqual([]);
  });

  test('x- properties and meta are allowed', () => {
    const template = withBlocks([{ ...paragraph('b1'), 'x-note': [1], meta: { t: 'any' } }]);
    expect(errorsOf({ ...template, 'x-owner': 'a', meta: {} })).toEqual([]);
  });

  test('an unknown namespaced block is accepted', () => {
    const block = { id: 'b1', t: 'x-acme/rating', props: { stars: 4 } };
    expect(errorsOf(withBlocks([block]))).toEqual([]);
  });
});

describe('underlay and overlay items', () => {
  const frame = { x: 0, y: 0, w: 10, h: 10 };
  test('name the pages they stand on, which canvas items do not', () => {
    const template = withBlocks([]);
    const [section] = template.sections as unknown as [Record<string, unknown>];
    section.overlay = [{ frame, block: paragraph('o'), pages: 'last' }];
    expect(errorsOf(template)).toEqual([]);
    section.overlay = [{ frame, block: paragraph('o'), pages: 'middle' }];
    expect(errorsOf(template).map(({ path }) => path)).toEqual(['sections[0].overlay[0].pages']);
    const canvas = {
      id: 'c',
      t: 'canvas',
      height: 50,
      children: [{ frame, block: paragraph('p'), pages: 'all' }],
    };
    expect(errorsOf(withBlocks([canvas])).map(({ path }) => path)).toEqual([
      'sections[0].body[0].children[0].pages',
    ]);
  });
});

describe('invalid templates', () => {
  const cases: [string, unknown, string][] = [
    ['unknown property', { ...paragraph('b1'), colour: 'red' }, 'colour'],
    ['unknown block type', { id: 'b1', t: 'video' }, ''],
    ['missing property', { id: 'b1', t: 'paragraph' }, 'runs'],
    ['bad ID', paragraph('has space'), 'id'],
    [
      'bad colour in a run',
      { id: 'b1', t: 'paragraph', runs: [{ r: 'text', text: 'a', marks: { color: 'red' } }] },
      'runs[0].marks.color',
    ],
    ['unknown run type', { id: 'b1', t: 'paragraph', runs: [{ r: 'video' }] }, 'runs[0]'],
    ['negative length', { id: 'b1', t: 'stack', children: [], gap: -1 }, 'gap'],
    [
      'nested block error',
      { id: 'b1', t: 'stack', children: [{ id: 'b2', t: 'toc' }] },
      'children[0].levels',
    ],
    [
      'plain http image',
      { id: 'b1', t: 'image', source: { kind: 'url', url: 'http://a.test/i.png' } },
      'source.url',
    ],
    ['badly named plugin', { id: 'b1', t: 'acme/rating' }, ''],
  ];

  test.each(cases)('%s', (_name, block, path) => {
    const at = path ? `sections[0].body[0].${path}` : 'sections[0].body[0]';
    expect(errorsOf(withBlocks([block]))).toContainEqual({ code: 'template.schema', path: at });
  });

  test('reports every error at once', () => {
    expect(errorsOf(withBlocks([paragraph('a b'), paragraph('c d')]))).toHaveLength(2);
  });

  test('caps missing and unknown property errors', () => {
    const unknown = Object.fromEntries(Array.from({ length: 500 }, (_, i) => [`k${i}`, 1]));
    expect(errorsOf(unknown)).toHaveLength(MAX_ERRORS);
  });

  test.each([
    [{ id: 'b1', t: 'shape', kind: 'star' }, 'kind'],
    [{ id: 'b1', t: 'shape', kind: 'rect', fill: { kind: 'plaid' } }, 'fill.kind'],
  ])('points at an unknown kind', (block, path) => {
    expect(errorsOf(withBlocks([block]))).toContainEqual({
      code: 'template.schema',
      path: `sections[0].body[0].${path}`,
    });
  });

  test('rejects another format version', () => {
    expect(errorsOf({ formatVersion: 3, sections: [] })).toEqual([
      { code: 'template.version', path: 'formatVersion' },
    ]);
  });

  test.each([[null], [4], ['template'], [[]]])('rejects %p', (input) => {
    expect(errorsOf(input)[0]?.code).toBe('template.schema');
  });

  test.each([undefined, Number.NaN, new Date(0), () => 0])('rejects non-JSON %p', (value) => {
    expect(errorsOf({ ...invoice, meta: { value } })[0]?.code).toBe('template.not_json');
  });

  test('a __proto__ property is an unknown property', () => {
    const input = JSON.parse('{"formatVersion":2,"sections":[],"__proto__":{}}');
    expect(errorsOf(input)).toEqual([{ code: 'template.schema', path: '__proto__' }]);
  });
});

describe('limits', () => {
  const nested = (depth: number) => {
    let block: object = paragraph('leaf');
    for (let i = 1; i < depth; i++) block = { id: `s${i}`, t: 'stack', children: [block] };
    return withBlocks([block]);
  };

  test('block depth', () => {
    expect(errorsOf(nested(LIMITS.blockDepth))).toEqual([]);
    expect(errorsOf(nested(LIMITS.blockDepth + 1))[0]?.code).toBe('template.depth');
  });

  test('block count', () => {
    const many = (n: number) => withBlocks(Array.from({ length: n }, (_, i) => paragraph(`b${i}`)));
    expect(errorsOf(many(LIMITS.blocks))).toEqual([]);
    expect(errorsOf(many(LIMITS.blocks + 1))[0]?.code).toBe('template.blocks');
  });

  test('string length', () => {
    const meta = { note: 'a'.repeat(LIMITS.stringLength + 1) };
    expect(errorsOf({ ...invoice, meta })).toEqual([
      { code: 'template.string_length', path: 'meta.note' },
    ]);
  });

  test('sample data size', () => {
    const rows = Array.from({ length: 20 }, () => 'a'.repeat(60_000));
    expect(errorsOf({ ...invoice, sampleData: { rows } })).toEqual([
      { code: 'template.sample_data_size', path: 'sampleData' },
    ]);
  });

  test.each(['meta', 'props', 'sampleData'])(
    'a component named %s does not escape the block limits',
    (name) => {
      const deep = nested(LIMITS.blockDepth + 1).sections[0]?.body;
      const template = { ...invoice, components: { [name]: deep } };
      expect(errorsOf(template)[0]?.code).toBe('template.depth');
    },
  );

  test('property name length', () => {
    const name = 'a'.repeat(LIMITS.keyLength);
    expect(errorsOf({ ...invoice, meta: { [name]: 1 } })).toEqual([]);
    expect(errorsOf({ ...invoice, styles: { [`${name}a`]: {} } })).toEqual([
      { code: 'template.key_length', path: 'styles' },
    ]);
  });

  test('x- data is not counted as blocks', () => {
    const events = Array.from({ length: LIMITS.blocks + 1 }, () => ({ t: '2026' }));
    let tree: object = { t: 'leaf' };
    for (let i = 0; i < LIMITS.blockDepth + 5; i++) tree = { t: 'node', child: tree };
    expect(errorsOf({ ...invoice, 'x-events': events, 'x-tree': tree })).toEqual([]);
  });

  test('a cycle ends with an error', () => {
    const meta: Record<string, unknown> = {};
    meta.self = meta;
    expect(errorsOf({ ...invoice, meta })[0]?.code).toBe('template.depth');
  });
});

describe('published JSON Schema', () => {
  test('the committed file is current (bun run scripts/generate-schema.ts)', () => {
    expect(published as unknown).toEqual(JSON.parse(JSON.stringify(templateSchema)));
  });

  test('uses only keywords and patterns the checker supports', () => {
    const visit = (schema: Schema) => {
      for (const key of Object.keys(schema)) expect(KEYWORDS).toContain(key);
      if (schema.pattern) expect(PATTERN_CHECKS[schema.pattern]).toBeDefined();
      for (const child of Object.values(schema.properties ?? {})) visit(child);
      for (const child of Object.values(schema.$defs ?? {})) visit(child);
      for (const child of schema.anyOf ?? []) visit(child);
      for (const child of Object.values(schema.patternProperties ?? {})) visit(child);
      if (schema.items) visit(schema.items);
      if (schema.additionalProperties) visit(schema.additionalProperties);
    };
    visit(published as unknown as Schema);
  });

  // The patterns here are our own, so RegExp is safe as the reference.
  test.each(Object.values(PATTERNS))('checker agrees with %s', (pattern) => {
    const samples = [
      '',
      'a',
      'A-1_b',
      'a b',
      'a'.repeat(64),
      'a'.repeat(65),
      '#00ffAA',
      '#00ff',
      '#00ffGG',
      'cmyk(0 0.2 1 0.1)',
      'cmyk(0 .5 1.0 0.1234)',
      'cmyk(0 0 0)',
      'cmyk(0 0 0 2)',
      'cmyk(0  0 0 0)',
      'cmyk(1.1 0 0 0)',
      'cmyk(1.01 0 0 0)',
      'cmyk(0 0 0 0.12345)',
      'cmyk(0 0 0 0',
      '5%',
      '100%',
      '12.5%',
      '12.%',
      '.5%',
      '1.234%',
      '1000%',
      '1.2.3%',
      'https://x',
      'http://x',
      'x-acme/rating',
      'x-/a',
      'x-a/',
      'x-a/b/c',
      'x-A/b',
      'EUR',
      'eur',
      'EURO',
    ];
    const reference = new RegExp(pattern);
    for (const sample of samples) {
      expect([sample, PATTERN_CHECKS[pattern]?.(sample)]).toEqual([sample, reference.test(sample)]);
    }
  });
});
