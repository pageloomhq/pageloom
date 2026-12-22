import { describe, expect, test } from 'bun:test';
import { insertText, type TemplateDocument, walkTemplate } from '@pageloom/core';
import { blockById, blocksById, cellPlace, lastOf, perTemplate } from './template-index';

const text = (id: string) => ({ id, t: 'paragraph', runs: [{ r: 'text', text: id }] });
const template = {
  formatVersion: 2,
  sections: [
    {
      id: 's1',
      page: { size: 'A4', margins: { top: 50, right: 50, bottom: 50, left: 50 } },
      header: { default: [text('h1')] },
      body: [
        text('p1'),
        { id: 'st', t: 'stack', children: [text('p2'), text('p3')] },
        {
          id: 'tb',
          t: 'table',
          columns: [{}, {}],
          rows: [[{ blocks: [text('c1')] }, { blocks: [text('c2')] }]],
        },
      ],
    },
  ],
} as unknown as TemplateDocument;

describe('blocks by ID', () => {
  test('finds the block a walk of the template finds, for every ID', () => {
    const found = new Map<string, unknown>();
    walkTemplate(template, (node) => {
      if (node.kind === 'Block' && !found.has(node.value.id)) found.set(node.value.id, node.value);
    });
    expect(found.size).toBe(8);
    for (const [id, block] of found) expect(blockById(template, id)).toBe(block as never);
    expect(blockById(template, 'missing')).toBeUndefined();
  });

  test('a changed template is read anew, the one before stays as it was', () => {
    const [id] = [...blocksById(template)].find(
      ([, block]) => block.t === 'paragraph' && block.runs.length > 0,
    ) as [string, unknown];
    const before = blockById(template, id);
    const next = insertText(template, { target: { block: id }, at: 0, text: 'New ' });
    expect(blockById(next, id)).not.toBe(before);
    expect(JSON.stringify(blockById(next, id))).toContain('New ');
    expect(blockById(template, id)).toBe(before);
  });

  test('a block outside any table has no cell', () => {
    expect(cellPlace(template, 'p1')).toBeUndefined();
    expect(cellPlace(template, 'missing')).toBeUndefined();
    expect(cellPlace(template, 'c2')).toEqual({ table: 'tb', row: 0, col: 1 });
  });
});

describe('kept answers', () => {
  test('perTemplate reads each version once', () => {
    let reads = 0;
    const sections = perTemplate((t) => {
      reads += 1;
      return t.sections.length;
    });
    sections(template);
    sections(template);
    expect(reads).toBe(1);
    sections({ ...template });
    expect(reads).toBe(2);
  });

  test('lastOf answers again only for the same arguments', () => {
    let reads = 0;
    const sum = lastOf((a: number, b: number) => {
      reads += 1;
      return a + b;
    });
    expect([sum(1, 2), sum(1, 2), sum(2, 2), sum(1, 2)]).toEqual([3, 3, 4, 3]);
    expect(reads).toBe(3);
  });
});
