import { describe, expect, test } from 'bun:test';
import fc from 'fast-check';
import { LIMITS } from '../model/limits';
import { templates } from '../model/testing/arbitraries';
import { fullTemplate, invoice, withBlocks } from '../model/testing/fixtures';
import type { Block, TemplateDocument } from '../model/types';
import { validateTemplate } from '../model/validate';
import { lintTemplate } from './linter';

function lint(input: unknown) {
  const result = validateTemplate(input);
  if (!result.ok) throw new Error(JSON.stringify(result.errors));
  return lintTemplate(result.template);
}

const found = (input: unknown) => lint(input).map(({ code, path }) => ({ code, path }));

const text = (id: string, more: object = {}) =>
  ({ id, t: 'paragraph', runs: [], ...more }) as Block;
const use = (id: string, ref: string): Block => ({ id, t: 'component', ref });
const stack = (id: string, children: Block[]): Block => ({ id, t: 'stack', children });

function template(body: Block[], more: Partial<TemplateDocument> = {}) {
  return { ...(withBlocks(body) as unknown as TemplateDocument), ...more };
}

describe('clean templates', () => {
  test('the design example has no issues', () => {
    expect(lint(invoice)).toEqual([]);
  });

  test('a template with resolved references has no issues', () => {
    expect(lint(fullTemplate)).toEqual([]);
  });

  test('never fails on a generated template', () => {
    fc.assert(
      fc.property(templates, (generated) => {
        for (const issue of lintTemplate(generated)) {
          expect(['error', 'warning']).toContain(issue.severity);
        }
      }),
      { numRuns: 300 },
    );
  });
});

describe('images', () => {
  const picture = (id: string, more: object = {}) =>
    ({ id, t: 'image', source: { kind: 'asset', assetId: 'logo' }, ...more }) as Block;
  const code = (id: string) => ({ id, t: 'qr', value: 'x' }) as Block;

  test('warn where one has no alternative text and is not marked decorative, and only a warning', () => {
    const body = [
      picture('a'),
      picture('b', { alt: 'A logo' }),
      picture('c', { alt: '   ' }),
      stack('s', [picture('d')]),
      code('q'),
      picture('e', { alt: '' }),
    ];
    const issues = lint(template(body));
    expect(issues.map(({ code, path, severity }) => ({ code, path, severity }))).toEqual([
      { code: 'lint.image_alt', path: 'sections[0].body[0]', severity: 'warning' },
      { code: 'lint.image_alt', path: 'sections[0].body[2]', severity: 'warning' },
      { code: 'lint.image_alt', path: 'sections[0].body[3].children[0]', severity: 'warning' },
    ]);
  });
});

describe('footnotes', () => {
  test('stand in the body, never inside another footnote', () => {
    const note = (runs: object[] = []) => ({ r: 'footnote', runs });
    const body = [text('a', { runs: [note([note()])] }), text('b', { runs: [note()] })];
    const input = template(body) as { sections: { header?: object }[] };
    (input.sections[0] as { header?: object }).header = {
      default: [text('h', { runs: [note()] })],
    };
    expect(found(input)).toEqual([
      { code: 'lint.footnote_place', path: 'sections[0].body[0].runs[0].runs[0]' },
      { code: 'lint.footnote_place', path: 'sections[0].header.default[0].runs[0]' },
    ]);
  });
});

describe('unique IDs', () => {
  const duplicate = (path: string) => ({ code: 'lint.duplicate_id' as const, path });

  test('across blocks and sections', () => {
    expect(found(template([text('a'), text('a'), text('s1')]))).toEqual([
      duplicate('sections[0].body[1].id'),
      duplicate('sections[0].body[2].id'),
    ]);
  });

  test('inside tables, canvases, headers, components and paints', () => {
    const body: Block[] = [
      text('a'),
      { id: 't', t: 'table', columns: [{}], rows: [[{ blocks: [text('a')] }]] },
      {
        id: 'c',
        t: 'canvas',
        height: 10,
        children: [{ frame: { x: 0, y: 0, w: 1, h: 1 }, block: text('a') }],
      },
      {
        id: 'r',
        t: 'shape',
        kind: 'rect',
        fill: { kind: 'pattern', tile: { w: 1, h: 1 }, content: [text('a')] },
      },
    ];
    const input = template(body, { components: { part: [text('a')] } });
    Object.assign(input.sections[0] as object, { header: { default: [text('a')] } });
    expect(new Set(found(input).map((issue) => issue.path))).toEqual(
      new Set([
        'sections[0].body[1].rows[0][0].blocks[0].id',
        'sections[0].body[2].children[0].block.id',
        'sections[0].body[3].fill.content[0].id',
        'sections[0].header.default[0].id',
        'components.part[0].id',
      ]),
    );
    expect(found(input)).toHaveLength(5);
  });

  test('among fonts', () => {
    const font = { id: 'f1', family: 'Inter', source: 'google' } as const;
    expect(found(template([], { fonts: [font, font] }))).toEqual([duplicate('fonts[1].id')]);
  });

  test('says where the ID was first used', () => {
    expect(lint(template([text('a'), text('a')]))[0]?.details).toEqual({
      id: 'a',
      first: 'sections[0].body[0].id',
    });
  });
});

describe('references', () => {
  test.each(['Missing', 'constructor', 'toString'])('unknown style %s', (style) => {
    expect(found(template([text('a', { style })]))).toEqual([
      { code: 'lint.unknown_style', path: 'sections[0].body[0].style' },
    ]);
  });

  test('unknown font in marks and styles', () => {
    const runs = [{ r: 'text', text: 'a', marks: { font: 'f9' } }];
    const input = template([text('a', { runs })], { styles: { Body: { font: 'f8' } } });
    expect(found(input)).toEqual([
      { code: 'lint.unknown_font', path: 'sections[0].body[0].runs[0].marks.font' },
      { code: 'lint.unknown_font', path: 'styles.Body.font' },
    ]);
  });

  test('unknown component, also inside a component', () => {
    const input = template([use('a', 'constructor')], { components: { part: [use('b', 'no')] } });
    expect(found(input)).toEqual([
      { code: 'lint.unknown_component', path: 'sections[0].body[0].ref' },
      { code: 'lint.unknown_component', path: 'components.part[0].ref' },
    ]);
  });

  test('cross-references and internal links', () => {
    const runs = [
      { r: 'ref', target: 'a', show: 'page' },
      { r: 'ref', target: 's1', show: 'page' },
      { r: 'text', text: 'x', marks: { link: '#gone' } },
      { r: 'text', text: 'y', marks: { link: '#a' } },
      { r: 'text', text: 'z', marks: { link: 'https://example.com/#top' } },
    ];
    expect(found(template([text('a', { runs })]))).toEqual([
      { code: 'lint.unknown_target', path: 'sections[0].body[0].runs[1].target' },
      { code: 'lint.unknown_target', path: 'sections[0].body[0].runs[2].marks.link' },
    ]);
  });

  test('ignores free JSON', () => {
    const meta = { style: 'no', t: 'component', ref: 'no', id: 's1' };
    expect(lint(template([text('a', { meta, 'x-data': meta })], { sampleData: meta }))).toEqual([]);
  });
});

describe('links', () => {
  const linked = (link: string) =>
    template([text('a', { runs: [{ r: 'text', text: 'x', marks: { link } }] })]);

  test.each([
    'https://example.com',
    'HTTP://example.com',
    'mailto:a@example.com',
    'tel:+441234',
    '#a',
  ])('allows %s', (link) => {
    expect(lint(linked(link))).toEqual([]);
  });

  test.each([
    'javascript:alert(1)',
    'file:///etc/passwd',
    'data:text/html,a',
    ' https://example.com',
    'example.com',
  ])('rejects %p', (link) => {
    expect(found(linked(link))).toEqual([
      { code: 'lint.unsafe_link', path: 'sections[0].body[0].runs[0].marks.link' },
    ]);
  });
});

describe('component cycles', () => {
  test('a component using itself', () => {
    const input = template([], { components: { a: [use('b1', 'a')] } });
    expect(lint(input)).toMatchObject([
      { code: 'lint.component_cycle', details: { components: ['a', 'a'], length: 1 } },
    ]);
  });

  test('a longer cycle through nested blocks, reported once', () => {
    const components = {
      a: [stack('b1', [use('b2', 'b')])],
      b: [use('b3', 'c')],
      c: [use('b4', 'a')],
    };
    expect(lint(template([use('b5', 'a')], { components }))).toMatchObject([
      { code: 'lint.component_cycle', details: { components: ['a', 'b', 'c', 'a'] } },
    ]);
  });

  test('one issue for each group of components that depend on each other', () => {
    const components = {
      a: [use('b1', 'b'), use('b2', 'a')],
      b: [use('b3', 'a'), use('b4', 'c')],
      c: [use('b5', 'd')],
      d: [use('b6', 'c')],
    };
    expect(lint(template([], { components })).map((issue) => issue.details?.components)).toEqual([
      ['c', 'd', 'c'],
      ['a', 'a'],
    ]);
  });

  test('thousands of interlinked components stay fast and small', () => {
    const n = 20_000;
    const components = Object.fromEntries(
      Array.from({ length: n }, (_, i) => [
        `c${i}`,
        [use(`a${i}`, `c${(i + 1) % n}`), use(`b${i}`, 'c0')],
      ]),
    );
    const input = template([], { components });
    const start = performance.now();
    const issues = lintTemplate(input);
    expect(performance.now() - start).toBeLessThan(5000);
    expect(issues).toHaveLength(1);
    expect(JSON.stringify(issues).length).toBeLessThan(1000);
  });

  test('shortens the names of a long cycle', () => {
    const components = Object.fromEntries(
      Array.from({ length: 30 }, (_, i) => [`c${i}`, [use(`a${i}`, `c${(i + 1) % 30}`)]]),
    );
    expect(lint(template([], { components }))[0]?.details).toEqual({
      components: ['c0', 'c1', 'c2', 'c3', 'c4', 'c5', 'c6', 'c7', 'c8', 'c0'],
      length: 30,
    });
  });

  test('using one component twice is not a cycle', () => {
    const components = { a: [use('b1', 'b'), use('b2', 'b')], b: [text('b3')] };
    expect(lint(template([use('b4', 'a')], { components }))).toEqual([]);
  });

  /** Components c0 to c(n-1), each using the next one `times` times. */
  function chain(n: number, times: number) {
    const components: Record<string, Block[]> = {};
    for (let i = 0; i < n; i++) {
      components[`c${i}`] =
        i === n - 1
          ? [text('leaf')]
          : Array.from({ length: times }, (_, j) => use(`u${i}-${j}`, `c${i + 1}`));
    }
    return template([use('start', 'c0')], { components });
  }

  test('expanded depth', () => {
    // Each component adds one level below the block that uses it.
    expect(lint(chain(LIMITS.blockDepth - 1, 1))).toEqual([]);
    expect(found(chain(LIMITS.blockDepth, 1))).toEqual([
      { code: 'lint.expanded_depth', path: 'sections' },
    ]);
  });

  test('expanded block count', () => {
    expect(lint(chain(40, 2))).toMatchObject([{ code: 'lint.expanded_blocks' }]);
  });

  test('a huge expanded count is capped, not Infinity', () => {
    const issue = lint(chain(1100, 2)).find((found) => found.code === 'lint.expanded_blocks');
    expect(issue?.details).toEqual({ blocks: LIMITS.blocks + 1 });
  });

  test('a very long chain does not overflow the stack', () => {
    expect(found(chain(20_000, 1))).toEqual([{ code: 'lint.expanded_depth', path: 'sections' }]);
  });
});
