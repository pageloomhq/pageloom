import { describe, expect, test } from 'bun:test';
import { build, type Run } from '@pageloom/core';
import { editView, segments, shownText, toDisplay, toModel } from './text-view';

const runs: Run[] = [
  { r: 'text', text: 'Hi ' },
  { r: 'field', path: 'name' },
  { r: 'text', text: '!' },
  { r: 'break' },
];

describe('text view', () => {
  test('fields show as {{path}} and map to one model unit', () => {
    const segs = segments(runs) ?? [];
    expect(shownText(runs)).toBe('Hi {{name}}!\n');
    expect(toDisplay(segs, 3)).toBe(3);
    expect(toDisplay(segs, 4)).toBe(11);
    expect(toDisplay(segs, 5)).toBe(12);
    expect(toDisplay(segs, 6)).toBe(13);
    expect(toModel(segs, 11)).toBe(4);
    expect(toModel(segs, 5)).toBe(3);
    expect(toModel(segs, 9)).toBe(4);
    expect(toModel(segs, 13)).toBe(6);
    expect(segments([{ r: 'ref', target: 'x', show: 'page' }])).toBeNull();
    expect(shownText([{ r: 'pageNumber' }, { r: 'pageCount' }])).toBe('{{page}}{{pages}}');
  });

  test('the edit view shows fields as chips, except inside a repeat', () => {
    const template = build.template([
      build.section([
        build.paragraph([build.text('Dear '), build.field('name')]),
        build.block({
          t: 'repeat',
          binding: 'rows',
          children: [build.paragraph([build.field('x')])],
        } as never),
      ]),
    ]);
    const { template: view, editable } = editView(template);
    const [first, repeat] = view.sections[0]?.body ?? [];
    expect((first as { runs: Run[] }).runs[1]).toMatchObject({ r: 'text', text: '{{name}}' });
    expect(editable.has(first?.id as string)).toBe(true);
    const inner = (repeat as { children: { runs: Run[] }[] }).children[0];
    expect(inner?.runs[0]).toMatchObject({ r: 'field' });
    expect(editable.size).toBe(1);
  });

  test('page numbers show as chips only while headers and footers are edited', () => {
    const footer = build.paragraph([build.text('Page '), build.pageNumber()], { id: 'foot' });
    const template = build.template([
      build.section([build.paragraph('Body', { id: 'body' })], { footer: { default: [footer] } }),
    ]);
    const plain = editView(template);
    expect(plain.editable.has('foot')).toBe(false);
    expect(plain.template.sections[0]?.footer?.default?.[0]).toEqual(footer);
    const running = editView(template, true);
    expect(running.editable.has('foot')).toBe(true);
    expect(running.lengths.get('foot')).toBe('Page {{page}}'.length);
  });

  test('spaces at the end are counted apart, and a text of spaces only keeps a line', () => {
    const template = build.template([
      build.section([build.paragraph('ab  ', { id: 'a' }), build.paragraph(' ', { id: 'b' })]),
    ]);
    const { lengths, trailing, template: view } = editView(template);
    expect([lengths.get('a'), trailing.get('a')]).toEqual([2, 2]);
    expect([lengths.get('b'), trailing.get('b')]).toEqual([0, 1]);
    expect(view.sections[0]?.body[1]).toMatchObject({ runs: [{ r: 'text', text: '\u200b' }] });
  });
});
