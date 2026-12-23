import { describe, expect, test } from 'bun:test';
import type { Run, TemplateDocument } from '@pageloom/core';
import { useEditor } from './store';
import { askedNow, clearEcho, getEcho, pageArrived, startWriting, step, typeText } from './typing';

const runs: Run[] = [
  { r: 'text', text: 'Hi 👍🏽 there' },
  { r: 'field', path: 'name' },
  { r: 'text', text: 'e\u0301' },
];

describe('caret steps', () => {
  test('move by grapheme, never inside an emoji or between a letter and its accent', () => {
    expect(step(runs, 3, 1)).toBe(7);
    expect(step(runs, 7, -1)).toBe(3);
    // The field is one unit.
    expect(step(runs, 13, 1)).toBe(14);
    expect(step(runs, 14, 1)).toBe(16);
    expect(step(runs, 16, 1)).toBeNull();
    expect(step(runs, 0, -1)).toBeNull();
  });

  test('move by word', () => {
    expect(step(runs, 0, 1, true)).toBe(2);
    expect(step(runs, 13, -1, true)).toBe(8);
  });
});

describe('typed text shown before its page', () => {
  test('a page takes away only the letters its layout knew of', () => {
    globalThis.requestAnimationFrame ??= (() => 0) as never;
    const template = {
      formatVersion: 2,
      sections: [
        {
          id: 's1',
          page: { size: 'A4', margins: { top: 50, right: 50, bottom: 50, left: 50 } },
          body: [{ id: 'p', t: 'paragraph', runs: [{ r: 'text', text: 'Hi' }] }],
        },
      ],
    } as unknown as TemplateDocument;
    useEditor.getState().load(template, 1);
    const end = { block: 'p', offset: 2 };
    useEditor.getState().setText({ anchor: end, focus: end });
    typeText('a');
    const asked = askedNow();
    typeText('b');
    typeText('c');
    expect(getEcho()).toEqual({ block: 'p', display: 2, text: 'abc' });
    pageArrived(asked);
    expect(getEcho()).toEqual({ block: 'p', display: 3, text: 'bc' });
    pageArrived(asked);
    expect(getEcho()?.text).toBe('bc');
    pageArrived(askedNow());
    expect(getEcho()).toBeNull();
    clearEcho();
  });
});

describe('a click on a blank page', () => {
  const load = (body: unknown[]) =>
    useEditor.getState().load(
      {
        formatVersion: 2,
        sections: [
          {
            id: 's1',
            page: { size: 'A4', margins: { top: 50, right: 50, bottom: 50, left: 50 } },
            body,
          },
        ],
      } as unknown as TemplateDocument,
      1,
    );

  test('starts an empty paragraph with the caret in it, as one step to undo', () => {
    load([]);
    expect(startWriting(0)).toBe(true);
    const { template, text } = useEditor.getState();
    expect(template?.sections[0]?.body).toMatchObject([{ t: 'paragraph' }]);
    expect(text?.focus).toEqual({ block: template?.sections[0]?.body[0]?.id as string, offset: 0 });
    useEditor.getState().undo();
    expect(useEditor.getState().template?.sections[0]?.body).toEqual([]);
  });

  test('a page with something on it is left alone', () => {
    load([{ id: 'p', t: 'paragraph', runs: [{ r: 'text', text: 'Hi' }] }]);
    expect(startWriting(0)).toBe(false);
    expect(useEditor.getState().template?.sections[0]?.body).toHaveLength(1);
  });
});
