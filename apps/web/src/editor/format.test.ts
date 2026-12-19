import { beforeEach, describe, expect, test } from 'bun:test';
import type { Block, Run, TemplateDocument } from '@pageloom/core';
import fc from 'fast-check';
import {
  applyFont,
  applyMarks,
  applyStyle,
  clearMarks,
  currentFont,
  currentMarks,
  currentSize,
  currentStyle,
  fontRefFor,
  formatShortcut,
  setParagraph,
  stepSize,
  toggle,
} from './format';
import { useEditor } from './store';
import { EMPTY_INDEX } from './text-index';
import { cutSelection, enter, erase, selectedText, setTextIndex, typeText } from './typing';

// Typing measures the echo at the next frame; tests have no frames.
globalThis.requestAnimationFrame ??= () => 0;

const template = (): TemplateDocument => ({
  formatVersion: 2,
  fonts: [{ id: 'body', family: 'Noto Sans', source: 'builtin' }],
  sections: [
    {
      id: 's',
      page: { size: 'A4', margins: { top: 36, right: 36, bottom: 36, left: 36 } },
      body: [
        {
          id: 'a',
          t: 'paragraph',
          runs: [
            { r: 'text', text: 'Hello ' },
            { r: 'text', text: 'world', marks: { bold: true } },
          ],
        },
        {
          id: 'b',
          t: 'paragraph',
          runs: [
            { r: 'text', text: 'Second ' },
            { r: 'field', path: 'x' },
          ],
        },
      ],
    },
  ],
});

const body = () => useEditor.getState().template?.sections[0]?.body as (Block & { runs: Run[] })[];
const select = (block: string, from: number, to = from, focusBlock = block) =>
  useEditor
    .getState()
    .setText({ anchor: { block, offset: from }, focus: { block: focusBlock, offset: to } });

beforeEach(() => {
  useEditor.getState().load(template(), 1);
  setTextIndex({ ...EMPTY_INDEX, blocks: ['a', 'b'] });
});

describe('marks', () => {
  test('bold on a selection, and the toolbar sees it', () => {
    select('a', 0, 5);
    expect(currentMarks(useEditor.getState().template as TemplateDocument).bold).toBeUndefined();
    toggle('bold');
    expect(body()[0]?.runs).toEqual([
      { r: 'text', text: 'Hello', marks: { bold: true } },
      { r: 'text', text: ' ' },
      { r: 'text', text: 'world', marks: { bold: true } },
    ]);
    expect(currentMarks(useEditor.getState().template as TemplateDocument).bold).toBe(true);
    // The selection stays.
    expect(useEditor.getState().text?.focus.offset).toBe(5);
  });

  test('a mark toggled at a caret goes to the next typed text, and is dropped when the caret moves', () => {
    select('a', 6);
    toggle('italic');
    expect(currentMarks(useEditor.getState().template as TemplateDocument).italic).toBe(true);
    typeText('big ');
    expect(body()[0]?.runs[1]).toEqual({ r: 'text', text: 'big ', marks: { italic: true } });
    toggle('bold');
    select('a', 2);
    expect(useEditor.getState().pending).toBeNull();
  });

  test('marks across blocks are one undo step', () => {
    select('a', 2, 3, 'b');
    applyMarks({ color: '#ff0000' });
    expect(body()[1]?.runs[0]).toEqual({ r: 'text', text: 'Sec', marks: { color: '#ff0000' } });
    expect(currentMarks(useEditor.getState().template as TemplateDocument).color).toBe('#ff0000');
    useEditor.getState().undo();
    expect(useEditor.getState().template).toEqual(template());
  });

  test('clear formatting and sizes', () => {
    select('a', 0, 11);
    applyMarks({ size: 14 });
    expect(currentSize(useEditor.getState().template as TemplateDocument)).toBe(14);
    clearMarks();
    expect(body()[0]?.runs).toEqual([{ r: 'text', text: 'Hello world' }]);
    expect(currentSize(useEditor.getState().template as TemplateDocument)).toBe(11);
    expect(stepSize(11, 1)).toBe(12);
    expect(stepSize(12, -1)).toBe(11);
    expect(stepSize(96, 1)).toBe(96);
  });
});

describe('paragraphs and styles', () => {
  test('alignment and styles apply to every block the selection touches', () => {
    select('a', 1, 1, 'b');
    setParagraph({ align: 'center' });
    expect(body().map((b) => (b as { paragraph?: unknown }).paragraph)).toEqual([
      { align: 'center' },
      { align: 'center' },
    ]);
    applyStyle('Heading 1');
    expect(body()[0]).toMatchObject({ t: 'heading', level: 1, style: 'Heading 1' });
    const now = useEditor.getState().template as TemplateDocument;
    expect(currentStyle(now)).toBe('Heading 1');
    expect(currentSize(now)).toBe(20);
  });

  test('shortcuts', () => {
    select('a', 0, 5);
    const key = (init: Partial<KeyboardEvent>) =>
      formatShortcut({
        ctrlKey: false,
        metaKey: false,
        altKey: false,
        shiftKey: false,
        key: '',
        code: '',
        ...init,
      } as KeyboardEvent);
    expect(key({ ctrlKey: true, key: 'u' })).toBe(true);
    expect(body()[0]?.runs[0]).toEqual({ r: 'text', text: 'Hello', marks: { underline: true } });
    expect(key({ ctrlKey: true, shiftKey: true, key: 'E' })).toBe(true);
    expect(body()[0]).toMatchObject({ paragraph: { align: 'center' } });
    expect(key({ altKey: true, shiftKey: true, code: 'Digit2' })).toBe(true);
    expect(body()[0]).toMatchObject({ t: 'heading', level: 2 });
    expect(key({ ctrlKey: true, key: 'q' })).toBe(false);
  });
});

describe('fonts', () => {
  test('a new family is listed in the template once and set as a mark', () => {
    select('a', 0, 5);
    applyFont('Lora', false);
    const now = useEditor.getState().template as TemplateDocument;
    expect(now.fonts?.[1]).toEqual({ id: 'lora', family: 'Lora', source: 'workspace' });
    expect(currentFont(now)).toBe('lora');
    expect(fontRefFor(now, 'Lora', false).id).toBe('lora');
    select('a', 0, 11);
    expect(currentFont(useEditor.getState().template as TemplateDocument)).toBeNull();
    // The default font is no mark at all.
    applyFont('Noto Sans', true);
    expect(currentFont(useEditor.getState().template as TemplateDocument)).toBeUndefined();
  });
});

describe('clipboard', () => {
  test('copies plain text with fields as placeholders, and cuts', () => {
    select('a', 6, 8, 'b');
    expect(selectedText()).toBe('world\nSecond {{x}}');
    select('a', 0, 6);
    expect(cutSelection()).toBe('Hello ');
    expect(body()[0]?.runs).toEqual([{ r: 'text', text: 'world', marks: { bold: true } }]);
  });
});

describe('undo grouping', () => {
  test('typing in one block is one step; a caret jump starts another', () => {
    select('a', 11);
    typeText('!');
    typeText('!');
    typeText('?');
    select('a', 0);
    typeText('>');
    expect(useEditor.getState().past).toHaveLength(2);
    useEditor.getState().undo();
    expect(body()[0]?.runs.at(-1)).toMatchObject({ text: 'world!!?' });
    useEditor.getState().undo();
    expect(useEditor.getState().template).toEqual(template());
    expect(useEditor.getState().text?.focus).toEqual({ block: 'a', offset: 11 });
  });

  test('a formatting change ends the group', () => {
    select('a', 11);
    typeText('a');
    toggle('bold');
    typeText('b');
    expect(useEditor.getState().past).toHaveLength(2);
  });

  test('undo then redo of any sequence of edits gives each template back', () => {
    const action = fc.oneof(
      fc.record({ kind: fc.constant('type' as const), text: fc.constantFrom('x', 'yz', ' ', 'é') }),
      fc.record({
        kind: fc.constant('erase' as const),
        dir: fc.constantFrom(-1 as const, 1 as const),
      }),
      fc.record({ kind: fc.constant('enter' as const) }),
      fc.record({ kind: fc.constant('jump' as const), at: fc.nat(30) }),
      fc.record({
        kind: fc.constant('mark' as const),
        mark: fc.constantFrom('bold' as const, 'italic' as const),
        length: fc.nat(4),
      }),
    );
    fc.assert(
      fc.property(fc.array(action, { maxLength: 25 }), (actions) => {
        useEditor.getState().load(template(), 1);
        setTextIndex({ ...EMPTY_INDEX, blocks: ['a', 'b'] });
        select('a', 0);
        const length = (id: string) =>
          (body().find((b) => b.id === id)?.runs ?? []).reduce(
            (n, run) => n + (run.r === 'text' ? run.text.length : 1),
            0,
          );
        for (const step of actions) {
          const caret = useEditor.getState().text?.focus;
          if (!caret || !body().some((b) => b.id === caret.block))
            select(body()[0]?.id as string, 0);
          const at = useEditor.getState().text?.focus as { block: string; offset: number };
          setTextIndex({ ...EMPTY_INDEX, blocks: body().map((b) => b.id) });
          if (step.kind === 'type') typeText(step.text);
          else if (step.kind === 'erase') erase(step.dir);
          else if (step.kind === 'enter') enter();
          else if (step.kind === 'jump') select(at.block, Math.min(step.at, length(at.block)));
          else {
            const end = Math.min(at.offset + step.length, length(at.block));
            select(at.block, at.offset, end);
            toggle(step.mark);
          }
        }
        const final = useEditor.getState().template;
        const steps = useEditor.getState().past.length;
        for (let i = 0; i < steps; i++) useEditor.getState().undo();
        expect(useEditor.getState().template).toEqual(template());
        for (let i = 0; i < steps; i++) useEditor.getState().redo();
        expect(useEditor.getState().template).toEqual(final);
      }),
      { numRuns: 150 },
    );
  });
});
