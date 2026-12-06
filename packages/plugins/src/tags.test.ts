import { describe, expect, test } from 'bun:test';
import { type Block, build } from '@pageloom/core';
import type { DisplayCommand } from '@pageloom/display-list';
import { render } from './testing';

const outline = (commands: readonly DisplayCommand[]) =>
  commands.flatMap((c) =>
    c.op === 'beginTag'
      ? [`<${c.role}>`]
      : c.op === 'endTag'
        ? ['</>']
        : c.op === 'path'
          ? ['path']
          : c.op === 'text'
            ? ['text']
            : [],
  );

describe('tags of the blocks', () => {
  test('mark the background and border of a container as an artifact, and not its content', async () => {
    const stack = {
      id: 's',
      t: 'stack',
      background: { kind: 'solid', color: '#eeeeee' },
      border: { top: { width: 1, paint: { kind: 'solid', color: '#000000' } } },
      children: [build.paragraph('Words', { id: 'p' })],
    } as never as Block;
    const result = await render([stack]);
    expect(outline(result.displayLists[0]?.commands ?? [])).toEqual([
      '<Div>',
      '<Artifact>',
      'path',
      'path',
      '</>',
      '<P>',
      'text',
      '</>',
      '</>',
    ]);
  });

  test('mark a rule and a shape as artifacts too, and a page of nothing as no tag at all', async () => {
    const rule = { id: 'r', t: 'horizontalRule' } as never as Block;
    const result = await render([rule]);
    expect(outline(result.displayLists[0]?.commands ?? [])).toEqual(['<Artifact>', 'path', '</>']);
    const empty = await render([]);
    expect(outline(empty.displayLists[0]?.commands ?? [])).toEqual([]);
  });

  test('give a table its rows and its cells, the header cells as headings of their columns', async () => {
    const table = {
      id: 't',
      t: 'table',
      binding: 'rows',
      columns: [
        { header: [{ r: 'text', text: 'Item' }], path: 'item' },
        { header: [{ r: 'text', text: 'Amount' }], path: 'amount', align: 'end' },
      ],
    } as never as Block;
    const rows = [
      { item: 'Pen', amount: 2 },
      { item: '', amount: 3 },
    ];
    const result = await render([table], { rows });
    // The backgrounds and borders of the boxes are artifacts, and left out here.
    const tags = (result.displayLists[0]?.commands ?? []).flatMap((c) =>
      c.op === 'beginTag' && c.role !== 'Artifact'
        ? [c.scope ? `${c.role}:${c.scope}` : c.role]
        : [],
    );
    expect(tags).toEqual([
      'Table',
      'TR',
      'TH:Column',
      'TH:Column',
      'TR',
      'TD',
      'TD',
      'TR',
      'TD',
      'TD',
    ]);
  });

  test('read a header repeated on the next page as an artifact', async () => {
    const table = {
      id: 't',
      t: 'table',
      binding: 'rows',
      columns: [{ header: [{ r: 'text', text: 'Item' }], path: 'item' }],
    } as never as Block;
    const rows = Array.from({ length: 40 }, (_, i) => ({ item: `Row ${i}` }));
    const result = await render([table], { rows }, 200);
    expect(result.displayLists.length).toBeGreaterThan(1);
    const second = (result.displayLists[1]?.commands ?? []).filter((c) => c.op === 'beginTag');
    // The header comes again, in an artifact, and the cells that follow are not headings.
    expect(second.map((c) => c.role).slice(0, 2)).toEqual(['Artifact', 'Table']);
    expect(second.filter((c) => c.role === 'TH')).toHaveLength(0);
  });
});
