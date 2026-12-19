import { beforeEach, describe, expect, test } from 'bun:test';
import {
  build,
  insertBlock,
  removeBlock,
  type TemplateDocument,
  updatePageSetup,
} from '@pageloom/core';
import { defaultMode, HISTORY, useEditor } from './store';

const fonts = [{ id: 'body', family: 'Noto Sans', source: 'builtin' as const }];
const flow = () =>
  build.template([build.section([build.paragraph([build.text('Hello')])])], { fonts });
const design = (): TemplateDocument => {
  const template = flow();
  const section = template.sections[0] as TemplateDocument['sections'][number];
  return {
    ...template,
    sections: [
      { ...section, body: [{ id: 'cv', t: 'canvas', height: 'page', children: [] } as never] },
    ],
  };
};

const editor = () => useEditor.getState();

beforeEach(() => editor().load(flow(), 3));

describe('editor store', () => {
  test('opens canvas-only templates in design mode and the rest in document mode', () => {
    expect(defaultMode(flow())).toBe('document');
    expect(defaultMode(design())).toBe('design');
    editor().load(design(), 1);
    expect(editor().mode).toBe('design');
  });

  test('switching mode keeps the template exactly as it was', () => {
    const before = JSON.stringify(editor().template);
    const version = editor().version;
    editor().setMode('design');
    editor().setMode('document');
    editor().setMode('design');
    expect(JSON.stringify(editor().template)).toBe(before);
    expect(editor().version).toBe(version);
    expect(editor().past).toHaveLength(0);
  });

  test('commands change the template; undo and redo step through them', () => {
    const original = editor().template as TemplateDocument;
    const section = original.sections[0]?.id as string;
    expect(
      editor().run((t) => updatePageSetup(t, { section, set: { orientation: 'landscape' } })),
    ).toBe(true);
    expect(editor().template?.sections[0]?.page.orientation).toBe('landscape');
    expect(editor().version).toBe(1);
    editor().undo();
    expect(editor().template).toEqual(original);
    editor().redo();
    expect(editor().template?.sections[0]?.page.orientation).toBe('landscape');
    expect(editor().version).toBe(3);
  });

  test('a refused command leaves the template and explains why', () => {
    const before = editor().template;
    expect(editor().run((t) => removeBlock(t, { id: 'nope' }))).toBe(false);
    expect(editor().template).toBe(before);
    expect(editor().problem).toMatch(/no longer exists/);
  });

  test('removing the selected block clears the selection, and history is capped', () => {
    const template = editor().template as TemplateDocument;
    const id = template.sections[0]?.body[0]?.id as string;
    editor().select(id);
    editor().run((t) => removeBlock(t, { id }));
    expect(editor().selection).toBeNull();
    const section = template.sections[0]?.id as string;
    for (let i = 0; i < HISTORY + 20; i += 1) {
      editor().run((t) =>
        insertBlock(t, {
          block: { id: `x${i}`, t: 'horizontalRule' } as never,
          at: { parent: { section } },
        }),
      );
    }
    expect(editor().past).toHaveLength(HISTORY);
  });

  test('zoom steps and limits', () => {
    editor().setZoom(1);
    editor().zoomIn();
    expect(editor().zoom).toBe(1.25);
    editor().setZoom(10);
    expect(editor().zoom).toBe(4);
    editor().zoomIn();
    expect(editor().zoom).toBe(4);
  });
});

describe('caret history', () => {
  test('undo puts the caret back where it was before the change', () => {
    const template = editor().template as TemplateDocument;
    const id = template.sections[0]?.body[0]?.id as string;
    const caret = { anchor: { block: id, offset: 2 }, focus: { block: id, offset: 2 } };
    editor().setText(caret);
    editor().run((t) =>
      insertBlock(t, { block: { id: 'hr', t: 'horizontalRule' } as never, at: { after: id } }),
    );
    editor().setText(null);
    editor().undo();
    expect(editor().text).toEqual(caret);
    expect(editor().selection).toBe(id);
  });
});
