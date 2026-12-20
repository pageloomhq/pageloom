import { describe, expect, test } from 'bun:test';
import type { Block, TemplateDocument } from '@pageloom/core';
import { componentList, componentView, freeName, instanceOf, withInstances } from './components';

const para = (id: string): Block =>
  ({ id, t: 'paragraph', runs: [{ r: 'text', text: id }] }) as Block;

const template: TemplateDocument = {
  formatVersion: 2,
  sections: [
    {
      id: 's1',
      page: { size: 'A4', margins: { top: 10, right: 10, bottom: 10, left: 10 } },
      header: { default: [para('h')] },
      body: [para('a'), { id: 'i1', t: 'component', ref: 'Head' } as Block],
    },
    { id: 's2', page: { size: 'A5', margins: { top: 5, right: 5, bottom: 5, left: 5 } }, body: [] },
  ],
  components: { Head: [para('c1'), para('c2')], Other: [para('o1')] },
};

describe('components in the studio', () => {
  test('the view of a component is its blocks on the first section’s page alone', () => {
    const view = componentView(template, 'Head');
    expect(view.sections).toEqual([
      { id: 's1', page: template.sections[0]?.page as never, body: [para('c1'), para('c2')] },
    ]);
    expect(Object.keys(view.components ?? {})).toEqual(['Other']);
    expect(componentView(template, 'Missing')).toBe(template);
  });

  test('engine copies name their instance', () => {
    expect(instanceOf('c1@i1')).toBe('i1');
    expect(instanceOf('c1~2@i1@inner')).toBe('i1');
    expect(instanceOf('c1')).toBeNull();
  });

  test('an instance gets the bounds of its copies as a box, after the others', () => {
    const boxes = [
      { id: 'a', x: 0, y: 0, width: 100, height: 10 },
      { id: 'c1@i1', x: 10, y: 20, width: 50, height: 10 },
      { id: 'c2@i1', x: 5, y: 30, width: 80, height: 15 },
    ];
    const out = withInstances(boxes);
    expect(out.at(-1)).toEqual({ id: 'i1', x: 5, y: 20, width: 80, height: 25 });
    expect(withInstances(boxes)).toBe(out);
  });

  test('names and uses', () => {
    expect(freeName(template)).toBe('Component');
    expect(freeName(template, 'Head')).toBe('Head 2');
    expect(componentList(template)).toEqual([
      { name: 'Head', uses: 1 },
      { name: 'Other', uses: 0 },
    ]);
  });
});
