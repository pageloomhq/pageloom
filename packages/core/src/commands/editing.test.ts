import { describe, expect, test } from 'bun:test';
import fc from 'fast-check';
import type { Block, Run, TemplateDocument } from '../model/types';
import { validateTemplate } from '../model/validate';
import { deleteText, insertBreak, insertText, joinBlocks, splitBlock } from './editing';
import { CommandError } from './error';
import { textLength } from './text';

const bold = { bold: true };
const doc = (body: Block[]): TemplateDocument =>
  Object.freeze({
    formatVersion: 2,
    sections: [
      { id: 's', page: { size: 'A4', margins: { top: 0, right: 0, bottom: 0, left: 0 } }, body },
    ],
  }) as TemplateDocument;
const para = (id: string, runs: Run[], t: 'paragraph' | 'heading' = 'paragraph'): Block =>
  (t === 'heading' ? { id, t, level: 1, runs } : { id, t, runs }) as Block;
const body = (template: TemplateDocument) => template.sections[0]?.body as Block[];
const runs = (template: TemplateDocument, i = 0) => (body(template)[i] as { runs: Run[] }).runs;
const code = (run: () => unknown) => {
  try {
    run();
  } catch (error) {
    return (error as CommandError).code;
  }
  return 'none';
};

describe('typing commands', () => {
  const base = doc([
    para('a', [
      { r: 'text', text: 'Hello ' },
      { r: 'text', text: 'world', marks: bold },
      { r: 'field', path: 'name' },
    ]),
    para('b', [{ r: 'text', text: 'Second' }]),
  ]);

  test('typed text takes the marks of the text before it', () => {
    const after = insertText(base, { target: { block: 'a' }, at: 8, text: 'XY' });
    expect(runs(after)).toEqual([
      { r: 'text', text: 'Hello ' },
      { r: 'text', text: 'woXYrld', marks: bold },
      { r: 'field', path: 'name' },
    ]);
    const start = insertText(base, { target: { block: 'a' }, at: 0, text: '>' });
    expect(runs(start)[0]).toEqual({ r: 'text', text: '>Hello ' });
    const plain = insertText(base, { target: { block: 'a' }, at: 8, text: '!', marks: null });
    expect(runs(plain).map((r) => (r.r === 'text' ? r.text : r.r))).toEqual([
      'Hello ',
      'wo',
      '!',
      'rld',
      'field',
    ]);
  });

  test('refuses new lines and bad offsets', () => {
    expect(code(() => insertText(base, { target: { block: 'a' }, at: 1, text: 'a\nb' }))).toBe(
      'command.invalid_value',
    );
    expect(code(() => insertText(base, { target: { block: 'a' }, at: 99, text: 'x' }))).toBe(
      'command.invalid_range',
    );
    expect(code(() => insertText(base, { target: { block: 'nope' }, at: 0, text: 'x' }))).toBe(
      'command.unknown_target',
    );
  });

  test('deletes across runs and a field as one unit', () => {
    const after = deleteText(base, { target: { block: 'a' }, from: 4, to: 12 });
    expect(runs(after)).toEqual([{ r: 'text', text: 'Hell' }]);
    const field = deleteText(base, { target: { block: 'a' }, from: 11, to: 12 });
    expect(runs(field).some((run) => run.r === 'field')).toBe(false);
  });

  test('Enter splits a paragraph; at the end of a heading it starts normal text', () => {
    const split = splitBlock(base, { id: 'a', at: 3, newId: 'a2' });
    expect(body(split).map((b) => b.id)).toEqual(['a', 'a2', 'b']);
    expect(runs(split, 0)).toEqual([{ r: 'text', text: 'Hel' }]);
    expect(textLength(runs(split, 1))).toBe(9);
    const heading = doc([para('h', [{ r: 'text', text: 'Title' }], 'heading')]);
    const end = splitBlock(heading, { id: 'h', at: 5, newId: 'p' });
    expect(body(end)[1]).toEqual({ id: 'p', t: 'paragraph', runs: [] });
    const middle = splitBlock(heading, { id: 'h', at: 2, newId: 'h2' });
    expect(body(middle)[1]).toMatchObject({ t: 'heading', level: 1 });
    expect(code(() => splitBlock(base, { id: 'a', at: 1, newId: 'b' }))).toBe(
      'command.duplicate_id',
    );
  });

  test('Shift+Enter inserts a line break run', () => {
    const after = insertBreak(base, { target: { block: 'b' }, at: 3 });
    expect(runs(after, 1)).toEqual([
      { r: 'text', text: 'Sec' },
      { r: 'break' },
      { r: 'text', text: 'ond' },
    ]);
  });

  test('Backspace at a start joins with the block before', () => {
    const joined = joinBlocks(base, { first: 'a', second: 'b' });
    expect(body(joined).map((b) => b.id)).toEqual(['a']);
    expect(runs(joined).at(-1)).toEqual({ r: 'text', text: 'Second' });
    expect(code(() => joinBlocks(base, { first: 'b', second: 'a' }))).toBe(
      'command.invalid_position',
    );
  });

  test('random edit sequences keep the template valid and inputs unchanged', () => {
    const before = JSON.stringify(base);
    fc.assert(
      fc.property(
        fc.array(
          fc.oneof(
            fc.record({
              kind: fc.constant('insert'),
              at: fc.nat(30),
              text: fc.string({ minLength: 1, maxLength: 4 }),
            }),
            fc.record({ kind: fc.constant('delete'), at: fc.nat(30), length: fc.nat(5) }),
            fc.record({ kind: fc.constant('split'), at: fc.nat(30) }),
            fc.record({ kind: fc.constant('join') }),
          ),
          { maxLength: 25 },
        ),
        (steps) => {
          let current = base;
          let n = 0;
          for (const step of steps) {
            const blocks = body(current);
            const first = blocks[0] as Block & { runs: Run[] };
            const length = textLength(first.runs);
            try {
              if (step.kind === 'insert') {
                current = insertText(current, {
                  target: { block: first.id },
                  at: Math.min(step.at, length),
                  text: step.text,
                });
              } else if (step.kind === 'delete') {
                const from = Math.min(step.at, length);
                current = deleteText(current, {
                  target: { block: first.id },
                  from,
                  to: Math.min(length, from + step.length),
                });
              } else if (step.kind === 'split') {
                n += 1;
                current = splitBlock(current, {
                  id: first.id,
                  at: Math.min(step.at, length),
                  newId: `n${n}`,
                });
              } else if (blocks[1]) {
                current = joinBlocks(current, { first: first.id, second: blocks[1].id });
              }
            } catch (error) {
              // Control characters and surrogate halves are refused, never half-applied.
              expect(error).toBeInstanceOf(CommandError);
            }
          }
          expect(validateTemplate(current).ok).toBe(true);
        },
      ),
      { numRuns: 200 },
    );
    expect(JSON.stringify(base)).toBe(before);
  });
});
