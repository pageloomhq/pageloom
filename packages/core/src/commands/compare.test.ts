import { describe, expect, it } from 'bun:test';
import * as build from '../builder';
import type { TemplateDocument } from '../model/types';
import { compareTemplates } from './compare';

const base = (): TemplateDocument =>
  build.template([
    build.section([
      build.heading(1, 'Invoice', { id: 'h' }),
      build.paragraph('Pay within 30 days.', { id: 'a' }),
      build.paragraph('Thanks.', { id: 'b' }),
      build.paragraph('Bye.', { id: 'c' }),
    ]),
  ]);

const blocks = (t: TemplateDocument) => (t.sections[0] as unknown as { body: unknown[] }).body;

describe('compareTemplates', () => {
  it('finds nothing between equal templates', () => {
    expect(compareTemplates(base(), base())).toEqual([]);
  });

  it('reports text changes, additions and removals', () => {
    const after = base();
    const list = blocks(after);
    list[1] = build.paragraph('Pay within 14 days.', { id: 'a' });
    list.splice(3, 1);
    list.push(build.paragraph('New terms.', { id: 'n' }));
    expect(compareTemplates(base(), after)).toEqual([
      {
        kind: 'changed',
        blockId: 'a',
        t: 'paragraph',
        before: 'Pay within 30 days.',
        after: 'Pay within 14 days.',
      },
      { kind: 'added', blockId: 'n', t: 'paragraph', after: 'New terms.' },
      { kind: 'removed', blockId: 'c', t: 'paragraph', before: 'Bye.' },
    ]);
  });

  it('marks only the block that moved', () => {
    const after = base();
    const list = blocks(after);
    const [c] = list.splice(3, 1);
    list.splice(1, 0, c);
    expect(compareTemplates(base(), after)).toEqual([
      { kind: 'moved', blockId: 'c', t: 'paragraph' },
    ]);
  });

  it('reports settings outside the blocks by area', () => {
    const after = { ...base(), language: 'de' } as TemplateDocument;
    expect(compareTemplates(base(), after)).toEqual([{ kind: 'settings', area: 'language' }]);
  });
});
