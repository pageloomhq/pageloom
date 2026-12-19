import { describe, expect, test } from 'bun:test';
import { type Block, newTable, type TemplateDocument } from '@pageloom/core';
import { describeBlock } from './a11y';

const template = (body: Block[]): TemplateDocument => ({
  formatVersion: 2,
  fonts: [{ id: 'body', family: 'Noto Sans', source: 'builtin' }],
  sections: [
    { id: 's', page: { size: 'A4', margins: { top: 36, right: 36, bottom: 36, left: 36 } }, body },
  ],
});

describe('where the caret is, in words', () => {
  test('headings, lists with their level, quotes, table cells and plain text', () => {
    const t = template([
      { id: 'h', t: 'heading', level: 2, runs: [] },
      { id: 'l', t: 'paragraph', runs: [], paragraph: { list: { kind: 'number', level: 1 } } },
      { id: 'q', t: 'paragraph', style: 'Quote', runs: [] },
      { id: 'p', t: 'paragraph', runs: [] },
      newTable('t', 2, 2),
    ] as Block[]);
    expect(describeBlock(t, 'h')).toBe('Heading 2');
    expect(describeBlock(t, 'l')).toBe('Numbered list, level 2');
    expect(describeBlock(t, 'q')).toBe('Quote');
    expect(describeBlock(t, 'p')).toBe('Text');
    expect(describeBlock(t, 't-3')).toBe('Table, row 2, column 2');
    expect(describeBlock(t, 'missing')).toBe('');
  });
});
