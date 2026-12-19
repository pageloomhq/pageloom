import { beforeEach, describe, expect, test } from 'bun:test';
import { type Block, newTable, type TemplateDocument } from '@pageloom/core';
import { useEditor } from './store';
import { applyBorders, applyPreset, tableTarget } from './table-props';

type Table = Extract<Block, { t: 'table' }>;

const doc = (): TemplateDocument => ({
  formatVersion: 2,
  fonts: [{ id: 'body', family: 'Noto Sans', source: 'builtin' }],
  sections: [
    {
      id: 's',
      page: { size: 'A4', margins: { top: 36, right: 36, bottom: 36, left: 36 } },
      body: [newTable('t', 4, 2) as Block],
    },
  ],
});
const table = (t: TemplateDocument) => t.sections[0]?.body[0] as Table;
const width = (t: TemplateDocument, r: number, c: number, side: 'top' | 'left') =>
  table(t).rows?.[r]?.[c]?.borders?.[side]?.width;

beforeEach(() => useEditor.getState().load(doc(), 1));

describe('table properties', () => {
  test('act on a cell selection, the caret cell, or the whole table', () => {
    const t = doc();
    const cell = (r: number, c: number) => table(t).rows?.[r]?.[c]?.blocks[0]?.id as string;
    expect(tableTarget(t, 't')).toMatchObject({ scope: 'table', to: { row: 3, col: 1 } });
    const { setText } = useEditor.getState();
    setText({ anchor: { block: cell(1, 0), offset: 0 }, focus: { block: cell(1, 0), offset: 0 } });
    expect(tableTarget(t, cell(1, 0))).toMatchObject({
      scope: 'cell',
      from: { row: 1, col: 0 },
      to: { row: 1, col: 0 },
    });
    setText({ anchor: { block: cell(0, 0), offset: 0 }, focus: { block: cell(2, 1), offset: 0 } });
    expect(tableTarget(t, cell(2, 1))).toMatchObject({ scope: 'cells', to: { row: 2, col: 1 } });
  });

  test('presets: zebra shades every other body row; grid goes back to the defaults', () => {
    let t = applyPreset(doc(), 't', 'zebra');
    const rows = table(t).rows ?? [];
    expect(rows.map((row) => Boolean(row[0]?.background))).toEqual([false, false, true, false]);
    expect(width(t, 1, 0, 'left')).toBe(0);
    expect(width(t, 1, 0, 'top')).toBe(0.5);
    t = applyPreset(t, 't', 'grid');
    expect(
      table(t)
        .rows?.flat()
        .every((cell) => !cell?.borders && !cell?.background),
    ).toBe(true);
  });

  test('outside borders line only the edge of the range', () => {
    const t = applyBorders(
      doc(),
      { table: 't', from: { row: 1, col: 0 }, to: { row: 2, col: 1 } },
      'outside',
    );
    expect(width(t, 1, 0, 'top')).toBe(0.5);
    expect(width(t, 2, 0, 'top')).toBe(0);
    expect(width(t, 1, 1, 'left')).toBe(0);
    expect(table(t).rows?.[0]?.[0]?.borders).toBeUndefined();
  });
});
