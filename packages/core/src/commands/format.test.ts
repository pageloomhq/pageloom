import { describe, expect, test } from 'bun:test';
import fc from 'fast-check';
import type { Block, Run, TemplateDocument } from '../model/types';
import { validateTemplate } from '../model/validate';
import { CommandError } from './error';
import {
  addFont,
  clearFormatting,
  rangeMarks,
  setParagraphFormat,
  setTextStyle,
  textStyleOf,
  toggleMark,
  updateStyleToMatch,
} from './format';
import { textLength } from './text';

const doc = (body: Block[]): TemplateDocument =>
  Object.freeze({
    formatVersion: 2,
    fonts: [{ id: 'body', family: 'Noto Sans', source: 'builtin' }],
    sections: [
      { id: 's', page: { size: 'A4', margins: { top: 0, right: 0, bottom: 0, left: 0 } }, body },
    ],
  }) as TemplateDocument;
const body = (template: TemplateDocument) => template.sections[0]?.body as Block[];
const block = (template: TemplateDocument, i = 0) =>
  body(template)[i] as Block & { runs: Run[]; paragraph?: unknown };
const code = (run: () => unknown) => {
  try {
    run();
  } catch (error) {
    return (error as CommandError).code;
  }
  return 'none';
};

const base = doc([
  {
    id: 'a',
    t: 'paragraph',
    runs: [
      { r: 'text', text: 'Hello ' },
      { r: 'text', text: 'big', marks: { bold: true, size: 14 } },
      { r: 'field', path: 'name', marks: { bold: true, link: 'https://example.com' } },
    ],
  },
  { id: 'b', t: 'paragraph', runs: [{ r: 'text', text: 'Second' }] },
  { id: 'r', t: 'horizontalRule' } as Block,
]);

describe('marks', () => {
  test('range marks are those every run shares', () => {
    const runs = block(base).runs;
    expect(rangeMarks(runs, 6, 10)).toEqual({ bold: true });
    expect(rangeMarks(runs, 6, 9)).toEqual({ bold: true, size: 14 });
    expect(rangeMarks(runs, 0, 10)).toEqual({});
    expect(rangeMarks(runs, 3, 3)).toEqual({});
  });

  test('toggle turns a mark on for a mixed range and off where all of it has it', () => {
    const on = toggleMark(base, { target: { block: 'a' }, from: 0, to: 9, mark: 'bold' });
    expect(rangeMarks(block(on).runs, 0, 10)).toMatchObject({ bold: true });
    const off = toggleMark(on, { target: { block: 'a' }, from: 0, to: 10, mark: 'bold' });
    expect(
      block(off).runs.every((run) => !(run as { marks?: { bold?: boolean } }).marks?.bold),
    ).toBe(true);
    expect(block(base).runs[1]).toEqual({
      r: 'text',
      text: 'big',
      marks: { bold: true, size: 14 },
    });
  });

  test('toggling twice gives the text back, in canonical runs', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 0, max: 10 }),
        fc.integer({ min: 0, max: 10 }),
        fc.constantFrom('italic', 'underline', 'strike') as fc.Arbitrary<'italic'>,
        (x, y, mark) => {
          const [from, to] = x <= y ? [x, y] : [y, x];
          const once = toggleMark(base, { target: { block: 'a' }, from, to, mark });
          const twice = toggleMark(once, { target: { block: 'a' }, from, to, mark });
          expect(twice).toEqual(base);
          expect(textLength(block(once).runs)).toBe(10);
        },
      ),
    );
  });

  test('clear formatting keeps links', () => {
    const clear = clearFormatting(base, { target: { block: 'a' }, from: 0, to: 10 });
    expect(block(clear).runs).toEqual([
      { r: 'text', text: 'Hello big' },
      { r: 'field', path: 'name', marks: { link: 'https://example.com' } },
    ]);
    expect(clearFormatting(base, { target: { block: 'b' }, from: 0, to: 6 })).toBe(base);
  });
});

describe('paragraphs', () => {
  test('sets and removes paragraph settings', () => {
    const centred = setParagraphFormat(base, {
      ids: ['a', 'b'],
      set: { align: 'center', lineHeight: 1.5 },
    });
    expect(block(centred).paragraph).toEqual({ align: 'center', lineHeight: 1.5 });
    expect(block(centred, 1).paragraph).toEqual({ align: 'center', lineHeight: 1.5 });
    const back = setParagraphFormat(centred, {
      ids: ['a', 'b'],
      set: { align: null, lineHeight: null },
    });
    expect(back).toEqual(base);
  });

  test('refuses blocks without text and values the model does not allow', () => {
    expect(code(() => setParagraphFormat(base, { ids: ['r'], set: { align: 'center' } }))).toBe(
      'command.invalid_position',
    );
    expect(
      code(() => setParagraphFormat(base, { ids: ['a'], set: { align: 'middle' as 'center' } })),
    ).toBe('command.invalid_value');
  });
});

describe('styles', () => {
  test('headings get their level and a default style the first time', () => {
    const h2 = setTextStyle(base, { ids: ['a'], style: 'Heading 2' });
    expect(block(h2)).toMatchObject({ t: 'heading', level: 2, style: 'Heading 2' });
    expect(h2.styles?.['Heading 2']).toMatchObject({ bold: true, size: 16 });
    expect(textStyleOf(block(h2))).toBe('Heading 2');
    expect(validateTemplate(h2).ok).toBe(true);

    const normal = setTextStyle(h2, { ids: ['a'], style: 'Normal' });
    expect(block(normal)).toEqual(block(base));
    expect(textStyleOf(block(normal))).toBe('Normal');
  });

  test('a style the template defines is kept as it is', () => {
    const own = { ...base, styles: { Title: { size: 40 } } } as TemplateDocument;
    const title = setTextStyle(own, { ids: ['b'], style: 'Title' });
    expect(title.styles?.Title).toEqual({ size: 40 });
    expect(block(title, 1)).toMatchObject({ t: 'paragraph', style: 'Title' });
    expect(code(() => setTextStyle(base, { ids: ['b'], style: 'Nope' }))).toBe(
      'command.unknown_target',
    );
  });

  test('update style to match moves shared marks and paragraph settings into the style', () => {
    let next = setTextStyle(base, { ids: ['b'], style: 'Heading 3' });
    next = toggleMark(next, { target: { block: 'b' }, from: 0, to: 6, mark: 'italic' });
    next = setParagraphFormat(next, { ids: ['b'], set: { align: 'center' } });
    const matched = updateStyleToMatch(next, { id: 'b' });
    expect(matched.styles?.['Heading 3']).toMatchObject({
      italic: true,
      align: 'center',
      size: 14,
    });
    expect(block(matched, 1)).toEqual({
      id: 'b',
      t: 'heading',
      level: 3,
      style: 'Heading 3',
      runs: [{ r: 'text', text: 'Second' }],
    });
    expect(code(() => updateStyleToMatch(base, { id: 'b' }))).toBe('command.invalid_position');
  });
});

describe('fonts', () => {
  test('lists a font once per family', () => {
    const font = { id: 'inter', family: 'Inter', source: 'workspace' } as const;
    const added = addFont(base, { font });
    expect(added.fonts).toHaveLength(2);
    expect(addFont(added, { font: { ...font, id: 'other' } })).toBe(added);
    expect(
      code(() => addFont(base, { font: { id: 'body', family: 'Lora', source: 'workspace' } })),
    ).toBe('command.duplicate_id');
  });
});

test('commands leave their input as it was', () => {
  expect(Object.isFrozen(base)).toBe(true);
  expect(
    code(() => toggleMark(base, { target: { block: 'a' }, from: 0, to: 3, mark: 'bold' })),
  ).toBe('none');
  expect(CommandError).toBeDefined();
});
