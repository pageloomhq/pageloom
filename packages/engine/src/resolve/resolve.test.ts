import { describe, expect, test } from 'bun:test';
import { build, type TemplateDocument } from '@pageloom/core';
import { readPath, textOf } from './data';
import { pageGeometry } from './page';
import { replaceRuns } from './runs';
import { resolveStyle } from './style';

describe('readPath', () => {
  const data = { a: { list: [{ b: 1 }], none: null } };

  test('follows own properties and list items', () => {
    expect(readPath(data, 'a.list.0.b')).toBe(1);
    expect(textOf(readPath(data, 'a.none'), 'a.none')).toBe('');
  });

  test('reads nothing inherited', () => {
    const missing = ['a.b', 'toString', 'a.__proto__', 'a.list.length', 'a.list.00', 'a.none.x'];
    for (const path of missing) expect(() => readPath(data, path)).toThrow('data.required');
  });
});

test('replaces runs inside a block and leaves free JSON alone', () => {
  const block = build.paragraph([build.field('n')], { id: 'p', meta: { r: 'field' } });
  const replaced = replaceRuns(block, { data: { n: 5 } });
  expect(replaced).toMatchObject({ runs: [{ r: 'text', text: '5' }], meta: { r: 'field' } });
  expect(block).toMatchObject({ runs: [{ r: 'field' }] });
  const table = build.table([{ cell: [build.field('x')] }], { id: 't' });
  expect(() => replaceRuns(table, { data: {} })).toThrow('Column cell content');
});

describe('resolveStyle', () => {
  const template = build.template([build.section([], { id: 's' })], {
    fonts: [{ id: 'f', family: 'A', source: 'builtin' }],
    styles: { big: { size: 20, color: '#ff8000', bold: true } },
  });

  test('applies a named style over the defaults', () => {
    expect(resolveStyle(template, 'big')).toMatchObject({
      font: 'f',
      size: 20,
      weight: 700,
      color: { kind: 'solid', color: [1, 128 / 255, 0] },
    });
  });

  test('reports what it does not draw', () => {
    expect(() => resolveStyle(template, { underline: true })).toThrow('underline');
    expect(() => resolveStyle(template, 'toString')).toThrow('does not exist');
    expect(() => resolveStyle({ ...template, fonts: [] }, undefined)).toThrow('font');
  });
});

test('turns a page setup into points', () => {
  const section = build.section([], { id: 's', page: { orientation: 'landscape' } });
  expect(pageGeometry(section, 's')).toMatchObject({
    size: { width: 841.89, height: 595.28 },
    headerDistance: 36,
  });
  const wide: TemplateDocument['sections'][number] = build.section([], {
    id: 's',
    page: { margins: { top: 0, right: 300, bottom: 0, left: 300 } },
  });
  expect(() => pageGeometry(wide, 's')).toThrow('no room');
});
