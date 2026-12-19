import { beforeEach, describe, expect, test } from 'bun:test';
import { newTable, type TemplateDocument } from '@pageloom/core';
import type { PageBox } from '../engine/protocol';
import { useEditor } from './store';
import {
  cellAt,
  cellRange,
  columnEdges,
  insertTableAtCaret,
  MIN_COLUMN,
  resizedWidths,
  type TableBlock,
  tableAction,
  tableOf,
} from './tables';
import { EMPTY_INDEX } from './text-index';
import { enter, erase, setTextIndex, tab, typeText } from './typing';

globalThis.requestAnimationFrame ??= () => 0;

const template = (): TemplateDocument => ({
  formatVersion: 2,
  fonts: [{ id: 'body', family: 'Noto Sans', source: 'builtin' }],
  sections: [
    {
      id: 's',
      page: { size: 'A4', margins: { top: 36, right: 36, bottom: 36, left: 36 } },
      body: [newTable('t', 2, 2), { id: 'p', t: 'paragraph', runs: [] }],
    },
  ],
});

const state = () => useEditor.getState();
const table = () => tableOf(state().template as TemplateDocument, 't') as TableBlock;
const caret = (block: string, offset = 0) =>
  state().setText({ anchor: { block, offset }, focus: { block, offset } });
const cellText = (row: number, col: number) =>
  (table().rows?.[row]?.[col]?.blocks ?? [])
    .map((block) =>
      'runs' in block
        ? (block.runs ?? []).map((run) => (run.r === 'text' ? run.text : '\n')).join('')
        : '',
    )
    .join('|');

beforeEach(() => {
  state().load(template(), 1);
  setTextIndex({ ...EMPTY_INDEX, blocks: ['t-0', 't-1', 't-2', 't-3', 'p'] });
  caret('t-0');
});

describe('tables in the text', () => {
  test('Tab moves to the next cell and Tab in the last cell adds a row', () => {
    typeText('a');
    tab(false);
    expect(state().text?.focus.block).toBe('t-1');
    caret('t-3');
    tab(false);
    expect(table().rows).toHaveLength(3);
    expect(
      cellAt(state().template as TemplateDocument, state().text?.focus.block as string),
    ).toEqual({
      table: 't',
      row: 2,
      col: 0,
    });
    tab(true);
    expect(state().text?.focus.block).toBe('t-3');
    state().undo();
    expect(table().rows).toHaveLength(2);
  });

  test('Enter in a cell is a line break and Backspace never joins cells', () => {
    caret('t-1');
    typeText('x');
    enter();
    typeText('y');
    expect(cellText(0, 1)).toBe('x\ny');
    caret('t-1', 0);
    erase(-1);
    expect(cellText(0, 0)).toBe('');
    expect(cellText(0, 1)).toBe('x\ny');
  });

  test('a selection across cells is a cell range; Delete empties the cells', () => {
    caret('t-0');
    typeText('a');
    caret('t-3');
    typeText('d');
    state().setText({ anchor: { block: 't-0', offset: 0 }, focus: { block: 't-3', offset: 1 } });
    expect(cellRange(state().template as TemplateDocument, state().text)).toEqual({
      table: 't',
      from: { row: 0, col: 0 },
      to: { row: 1, col: 1 },
    });
    erase(-1);
    expect([cellText(0, 0), cellText(1, 1)]).toEqual(['', '']);
    expect(state().text?.focus).toEqual({ block: 't-0', offset: 0 });
  });

  test('the table menu merges, splits, inserts and deletes', () => {
    typeText('a');
    state().setText({ anchor: { block: 't-0', offset: 0 }, focus: { block: 't-1', offset: 0 } });
    expect(tableAction('merge')).toBe(true);
    expect(table().rows?.[0]).toEqual([expect.objectContaining({ colspan: 2 }), null]);
    caret('t-0');
    expect(tableAction('split')).toBe(true);
    expect(table().rows?.[0]?.[1]).not.toBeNull();
    expect(tableAction('rowBelow')).toBe(true);
    expect(table().rows).toHaveLength(3);
    expect(state().text?.focus.block).not.toBe('t-0');
    expect(tableAction('colRight')).toBe(true);
    expect(table().columns).toHaveLength(3);
    expect(tableAction('headerRow')).toBe(true);
    expect(table().headerRows).toBe(0);
    expect(tableAction('deleteCol')).toBe(true);
    expect(table().columns).toHaveLength(2);
    expect(tableAction('deleteTable')).toBe(true);
    expect(tableOf(state().template as TemplateDocument, 't')).toBeUndefined();
  });

  test('a table goes before an empty paragraph, with the caret in its first cell', () => {
    caret('p');
    insertTableAtCaret(2, 3);
    const body = state().template?.sections[0]?.body ?? [];
    expect(body.map((block) => block.t)).toEqual(['table', 'table', 'paragraph']);
    const added = body[1] as TableBlock;
    expect(added.columns).toHaveLength(3);
    expect(state().text?.focus.block).toBe(`${added.id}-0`);
  });
});

describe('column resizing', () => {
  const box = (id: string, x: number, width: number): PageBox => ({
    id,
    x,
    y: 0,
    width,
    height: 20,
  });

  test('edges come from the cell boxes, merged cells included', () => {
    const t = newTable('t', 2, 3);
    const rows = t.rows as NonNullable<typeof t.rows>;
    rows[0] = [
      { ...rows[0]?.[0], blocks: rows[0]?.[0]?.blocks ?? [], colspan: 2 },
      null,
      rows[0]?.[2] ?? null,
    ];
    const edges = columnEdges(t, [
      box('t.r0c0', 10, 200),
      box('t.r0c2', 210, 100),
      box('t.r1c0', 10, 80),
      box('t.r1c1', 90, 120),
      box('other.r0c0', 0, 5),
    ]);
    expect(edges).toEqual([10, 90, 210, 310]);
  });

  test('the neighbour gives up space, never below the minimum', () => {
    expect(resizedWidths([0, 100, 200, 300], 1, 30)).toEqual([130, 70, 100]);
    expect(resizedWidths([0, 100, 200, 300], 1, 500)).toEqual([200 - MIN_COLUMN, MIN_COLUMN, 100]);
    expect(resizedWidths([0, undefined, 200], 1, 10)).toBeNull();
  });
});
