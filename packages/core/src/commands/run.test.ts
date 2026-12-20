import { describe, expect, test } from 'bun:test';
import { invoice } from '../model/testing/fixtures';
import type { Block } from '../model/types';
import { validateTemplate } from '../model/validate';
import { findBlockById, templateOutline } from './outline';
import { MOST_COMMANDS, RunError, runCommands } from './run';

const base = structuredClone(invoice);
const para = (id: string, text = 'Hello'): Block => ({
  id,
  t: 'paragraph',
  runs: [{ r: 'text', text }],
});

function runError(fn: () => unknown): RunError {
  try {
    fn();
  } catch (error) {
    if (error instanceof RunError) return error;
    throw error;
  }
  throw new Error('expected a RunError');
}

describe('runCommands', () => {
  test('applies the commands in order', () => {
    const next = runCommands(base, [
      { command: 'insertBlock', args: { block: para('n1', 'First'), at: { before: 'b1' } } },
      { command: 'insertBlock', args: { block: para('n2', 'Second'), at: { after: 'n1' } } },
      {
        command: 'updateBlock',
        args: { id: 'n2', set: { runs: [{ r: 'text', text: 'Changed' }] } },
      },
    ]);
    expect(next.sections[0]?.body.slice(0, 2).map((b) => b.id)).toEqual(['n1', 'n2']);
    expect(findBlockById(next, 'n2')).toMatchObject({ runs: [{ text: 'Changed' }] });
    expect(validateTemplate(next)).toMatchObject({ ok: true });
    expect(findBlockById(base, 'n1')).toBeNull();
  });

  test('names the first command that fails and changes nothing', () => {
    const before = JSON.stringify(base);
    const error = runError(() =>
      runCommands(base, [
        { command: 'insertBlock', args: { block: para('n1'), at: { before: 'b1' } } },
        { command: 'insertBlock', args: { block: para('n1'), at: { before: 'b1' } } },
      ]),
    );
    expect(error).toMatchObject({ index: 1, command: 'insertBlock' });
    expect(error.reason).toStartWith('command.duplicate_id');
    expect(JSON.stringify(base)).toBe(before);
  });

  test('refuses unknown commands, non-object arguments and long lists', () => {
    expect(runError(() => runCommands(base, [{ command: 'eval', args: {} }]))).toMatchObject({
      index: 0,
      reason: 'unknown command',
    });
    expect(runError(() => runCommands(base, [{ command: 'toString', args: {} }])).reason).toBe(
      'unknown command',
    );
    expect(runError(() => runCommands(base, [{ command: 'removeBlock', args: 'b1' }])).reason).toBe(
      'arguments must be an object',
    );
    const many = Array.from({ length: MOST_COMMANDS + 1 }, () => ({
      command: 'removeBlock',
      args: { id: 'b1' },
    }));
    expect(runError(() => runCommands(base, many)).command).toBe('list');
  });
});

describe('templateOutline', () => {
  test('lists sections, blocks with short text, and data fields', () => {
    const outline = templateOutline(
      runCommands(base, [
        {
          command: 'insertBlock',
          args: {
            block: {
              id: 'n1',
              t: 'paragraph',
              runs: [
                { r: 'text', text: 'Total: ' },
                { r: 'field', path: 'total' },
                { r: 'text', text: 'x'.repeat(200) },
              ],
            },
            at: { before: 'b1' },
          },
        },
      ]),
    );
    const first = outline.sections[0]?.blocks[0];
    expect(first).toMatchObject({ id: 'n1', t: 'paragraph', fields: ['total'] });
    expect(first?.text).toStartWith('Total: {{total}}x');
    expect(first?.text?.length).toBe(80);
    expect(outline.sections[0]?.blocks.map((b) => b.id)).toContain('b1');
    expect(Array.isArray(outline.dataFields)).toBe(true);
  });

  test('findBlockById returns null for a missing id', () => {
    expect(findBlockById(base, 'nope')).toBeNull();
    expect(findBlockById(base, 'b1')?.id).toBe('b1');
  });
});
