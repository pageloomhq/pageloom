import { describe, expect, test } from 'bun:test';
import { build, type TemplateDocument } from '@pageloom/core';
import { buildTree, sectionCanvas, siblings } from './tree';

describe('outline tree', () => {
  test('lists sections and nested blocks, and knows canvas items', () => {
    const template: TemplateDocument = {
      ...build.template([build.section([build.paragraph([build.text('Hello there')])])]),
    };
    const section = template.sections[0] as TemplateDocument['sections'][number];
    const withCanvas: TemplateDocument = {
      ...template,
      sections: [
        {
          ...section,
          body: [
            ...section.body,
            {
              id: 'cv',
              t: 'canvas',
              height: 'page',
              children: [
                {
                  frame: { x: 1, y: 2, w: 3, h: 4, rotation: 0 },
                  block: { id: 'q', t: 'qr', value: 'x' },
                },
              ],
            } as never,
          ],
        },
      ],
    };
    const tree = buildTree(withCanvas);
    expect(tree.sections[0]?.blocks.map((b) => b.label)).toEqual([
      'Text: Hello there',
      'Design canvas',
    ]);
    expect(tree.sections[0]?.blocks[1]?.children.map((b) => b.id)).toEqual(['q']);
    expect(tree.places.get('q')).toEqual({ section: 0, area: 'body', canvas: 'cv', index: 0 });
    expect(tree.canvasItems.has('q')).toBe(true);
    expect(sectionCanvas(withCanvas, 0)).toBe('cv');
  });

  test('places blocks inside containers and lists', () => {
    const template = build.template([
      build.section([
        build.stack([build.paragraph([build.text('In a stack')])], { gap: 0 }),
        {
          id: '',
          t: 'list',
          ordered: false,
          items: [[build.paragraph([build.text('Item')])]],
        } as never,
      ]),
    ]);
    const tree = buildTree(template);
    const [stack, list] = tree.sections[0]?.blocks ?? [];
    expect(stack?.children.map((child) => child.label)).toEqual(['Text: In a stack']);
    expect(list?.children.map((child) => child.label)).toEqual(['Text: Item']);
    for (const place of tree.places.values())
      expect(place).toMatchObject({ section: 0, area: 'body' });
  });
});

test('siblings are the blocks of the list a block stands in, at any depth', () => {
  const block = (id: string, more = {}) => ({ id, t: 'paragraph', runs: [], ...more });
  const template = {
    formatVersion: 2,
    sections: [
      {
        id: 's',
        page: {},
        body: [block('a'), { id: 'k', t: 'stack', children: [block('b'), block('c')] }],
      },
    ],
  } as never;
  const ids = (id: string) => siblings(template, id)?.map((found) => found.id);
  expect(ids('a')).toEqual(['a', 'k']);
  expect(ids('c')).toEqual(['b', 'c']);
  expect(siblings(template, 'missing')).toBeNull();
});
