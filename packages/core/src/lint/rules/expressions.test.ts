import { describe, expect, test } from 'bun:test';
import type { TemplateDocument } from '../../model/types';
import { lintTemplate } from '../linter';

const template = (extra: object, body: object[] = []) =>
  ({
    formatVersion: 2,
    sections: [
      { id: 's', page: { size: 'A4', margins: { top: 0, right: 0, bottom: 0, left: 0 } }, body },
    ],
    ...extra,
  }) as TemplateDocument;
const found = (input: TemplateDocument) =>
  lintTemplate(input).map(({ code, path }) => [code, path]);

describe('the linter on expressions', () => {
  test('accepts expressions that can be read', () => {
    const body = [{ id: 'i', t: 'if', when: 'total > 0', children: [] }];
    expect(found(template({ computed: { total: 'sum(items, qty)' } }, body))).toEqual([]);
  });

  test('reports each one that cannot, where it is', () => {
    const body = [
      { id: 'i', t: 'if', when: 'a,', children: [] },
      { id: 'r', t: 'repeat', binding: 'items', where: '(', sortBy: 'a b', children: [] },
      { id: 'p', t: 'paragraph', runs: [], styleWhen: [{ when: '1 ()', style: {} }] },
    ];
    const input = template({ computed: { total: 'eval(1)' } }, body);
    (input.sections[0] as { when?: string }).when = ';';
    expect(found(input).map(([code]) => code)).toEqual(Array(6).fill('lint.expression'));
    expect(found(input).map(([, path]) => path)).toContain('computed.total');
    expect(found(input).map(([, path]) => path)).toContain('sections[0].body[1].sortBy');
  });

  test('reports computed values that go round', () => {
    for (const computed of [
      { a: 'a + 1' },
      { a: 'b', b: 'c', c: 'a' },
      { a: 'sum(l, $root.a)' },
      { a: 'sum(l, $parent.a)' },
    ]) {
      expect(found(template({ computed })).map(([code]) => code)).toContain('lint.computed_cycle');
    }
    const shared = { a: 'b + c', b: 'd', c: 'd', d: '1', e: 'sum(l, x)' };
    expect(found(template({ computed: shared }))).toEqual([]);
  });

  test('reports a chain too deep once, however long', () => {
    const computed = Object.fromEntries(
      Array.from({ length: 20_000 }, (_, i) => [`c${i}`, i === 19_999 ? '1' : `c${i + 1}`]),
    );
    expect(found(template({ computed })).map(([code]) => code)).toEqual(['lint.computed_depth']);
  });

  test('reads the row conditions of tables', () => {
    const table = { id: 't', t: 'table', columns: [], rowStyleWhen: [{ when: '((', style: {} }] };
    expect(found(template({}, [table]))).toEqual([
      ['lint.expression', 'sections[0].body[0].rowStyleWhen[0].when'],
    ]);
  });

  test('takes only plain computed names, which a path can name', () => {
    for (const name of ['totals.due', '', 'total ', 'true', '$root', 'and', 'a b', '1a']) {
      expect(found(template({ computed: { [name]: '1' } }))).toEqual([
        ['lint.computed_name', expect.any(String)],
      ]);
    }
    expect(found(template({ computed: { grandTotal: '1', _x2: '2', कुल: '3' } }))).toEqual([]);
  });

  test('reports computed names that an item would stand before', () => {
    const rate = '0.1';
    const codes = (computed: object, body: object[] = []) =>
      found(template({ computed }, body)).map(([code]) => code);
    expect(codes({ rate, tax: 'sum(items, price * rate)' })).toEqual(['lint.shadowed_computed']);
    expect(codes({ rate, tax: 'sum(items, price * $root.rate)' })).toEqual([]);
    expect(codes({ rate, tax: 'sum(items, price) * rate' })).toEqual([]);
    const repeat = { id: 'r', t: 'repeat', binding: 'items', where: 'rate > 0', children: [] };
    expect(codes({ rate }, [repeat])).toEqual(['lint.shadowed_computed']);
  });

  test('reports formats that cannot work, with no data at all', () => {
    const body = [
      {
        id: 'p',
        t: 'paragraph',
        runs: [{ r: 'field', path: 'a', format: { type: 'currency', currency: 'rupees' } }],
      },
      { id: 't', t: 'table', columns: [{ path: 'b', format: { type: 'integer', decimals: 2 } }] },
    ];
    expect(found(template({}, body))).toEqual([
      ['lint.format', 'sections[0].body[0].runs[0].format'],
      ['lint.format', 'sections[0].body[1].columns[0].format'],
    ]);
  });

  test('reports computed names read bare inside a repeat, once each', () => {
    const inside = [
      { id: 'p', t: 'paragraph', runs: [{ r: 'field', path: 'total' }] },
      { id: 't', t: 'table', binding: 'total', columns: [] },
      { id: 'i', t: 'if', when: 'total > 0', children: [] },
      { id: 'q', t: 'paragraph', runs: [{ r: 'field', path: '$root.total' }] },
    ];
    const repeat = { id: 'r', t: 'repeat', binding: 'rows', children: inside };
    expect(found(template({ computed: { total: '1' } }, [repeat]))).toEqual([
      ['lint.shadowed_computed', 'sections[0].body[0].children[2].when'],
      ['lint.shadowed_computed', 'sections[0].body[0].children[0].runs[0].path'],
      ['lint.shadowed_computed', 'sections[0].body[0].children[1].binding'],
    ]);
  });

  test('lets a repeat use a computed value by way of $root', () => {
    const inner = { id: 'i', t: 'if', when: 'n > $root.limit', children: [] };
    const repeat = { id: 'r', t: 'repeat', binding: 'rows', children: [inner] };
    const where = { ...repeat, where: 'n > $root.limit' };
    expect(found(template({ computed: { limit: '1' } }, [where]))).toEqual([]);
  });

  test('reads what deeply nested repeats hold once', () => {
    let block: object = { id: 'p', t: 'paragraph', runs: [{ r: 'field', path: 'x' }] };
    for (let i = 0; i < 60; i++) {
      const children = [
        block,
        ...Array.from({ length: 200 }, (_, j) => ({
          id: `q${i}_${j}`,
          t: 'paragraph',
          runs: [{ r: 'field', path: 'x' }],
        })),
      ];
      block = { id: `r${i}`, t: 'repeat', binding: 'rows', children };
    }
    const started = performance.now();
    expect(found(template({}, [block]))).toEqual([]);
    expect(performance.now() - started).toBeLessThan(3000);
  });

  test('reports a bare computed name in a style condition inside a repeat', () => {
    const styled = {
      id: 'p',
      t: 'paragraph',
      runs: [],
      styleWhen: [{ when: 'total > 0', style: {} }],
    };
    const repeat = { id: 'r', t: 'repeat', binding: 'rows', children: [styled] };
    expect(found(template({ computed: { total: '1' } }, [repeat]))).toEqual([
      ['lint.shadowed_computed', 'sections[0].body[0].children[0].styleWhen[0].when'],
    ]);
    expect(found(template({ computed: { total: '1' } }, [styled]))).toEqual([]);
  });

  test('reports bare computed names in components that a repeat uses, however deep', () => {
    const shown = { id: 'p', t: 'paragraph', runs: [{ r: 'field', path: 'total' }] };
    const components = { outer: [{ id: 'u', t: 'component', ref: 'inner' }], inner: [shown] };
    const use = { id: 'c', t: 'component', ref: 'outer' };
    const computed = { total: '1' };
    const repeat = { id: 'r', t: 'repeat', binding: 'rows', children: [use] };
    expect(found(template({ computed, components }, [repeat])).map(([code]) => code)).toEqual([
      'lint.shadowed_computed',
    ]);
    expect(found(template({ computed, components }, [use]))).toEqual([]);
  });
});
