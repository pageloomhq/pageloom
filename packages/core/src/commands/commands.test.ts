import { describe, expect, test } from 'bun:test';
import { lintTemplate } from '../lint/linter';
import { LIMITS } from '../model/limits';
import { fullTemplate, invoice } from '../model/testing/fixtures';
import type { Block, TemplateDocument } from '../model/types';
import { validateTemplate } from '../model/validate';
import { insertBlock, moveBlock, updateBlock, wrapInStack } from './blocks';
import { CommandError, type CommandErrorCode } from './error';
import { insertField, setRunMarks } from './inline';
import { getAt, survey } from './locate';
import type { Parent } from './position';

function freeze<T>(value: T): T {
  if (typeof value === 'object' && value !== null) {
    for (const child of Object.values(value)) freeze(child);
    Object.freeze(value);
  }
  return value;
}

const base = freeze(structuredClone(invoice));
const full = freeze(structuredClone(fullTemplate));

const para = (id: string, text = 'Hello'): Block => ({
  id,
  t: 'paragraph',
  runs: [{ r: 'text', text }],
});
const frame = { x: 1, y: 2, w: 30, h: 40 };

const blockOf = (template: TemplateDocument, id: string) =>
  getAt(template, survey(template).blocks.get(id)?.trail ?? ['missing']) as Block;
const bodyIds = (template: TemplateDocument) => template.sections[0]?.body.map((b) => b.id);
const runsOf = (template: TemplateDocument, id: string) =>
  (blockOf(template, id) as { runs: unknown[] }).runs;

function valid(template: TemplateDocument): TemplateDocument {
  expect(validateTemplate(template)).toMatchObject({ ok: true });
  expect(lintTemplate(template).filter((i) => i.code === 'lint.duplicate_id')).toEqual([]);
  return template;
}

function fails(code: CommandErrorCode, run: () => unknown) {
  expect(run).toThrow(CommandError);
  try {
    run();
  } catch (error) {
    expect((error as CommandError).code).toBe(code);
  }
}

describe('insertBlock', () => {
  test('inserts before, after and at an index', () => {
    let next = insertBlock(base, { block: para('n1'), at: { before: 'b1' } });
    next = insertBlock(next, { block: para('n2'), at: { after: 'b1' } });
    next = insertBlock(next, { block: para('n3'), at: { parent: { section: 's1' } } });
    next = insertBlock(next, { block: para('n4'), at: { parent: { section: 's1' }, index: 1 } });
    expect(bodyIds(valid(next))).toEqual(['n1', 'n4', 'b1', 'n2', 'b2', 'n3']);
  });

  test('shares the parts it does not change', () => {
    const next = insertBlock(base, { block: para('n1'), at: { after: 'b2' } });
    expect(next.sections[0]?.body[0]).toBe(base.sections[0]?.body[0] as Block);
    expect(next.styles).toBe(base.styles as NonNullable<TemplateDocument['styles']>);
  });

  const parents: [string, Parent][] = [
    ['header', { section: 's1', area: 'header', variant: 'default' }],
    ['hidden first header', { section: 's1', area: 'header', variant: 'first' }],
    ['missing footer', { section: 's1', area: 'footer', variant: 'last' }],
    ['component', { component: 'terms' }],
    ['row', { block: 'p4' }],
    ['else', { block: 'p16', slot: 'else' }],
    ['list item', { block: 'p2', item: 0 }],
    ['cell', { block: 'p3', row: 0, column: 0 }],
  ];
  test.each(parents)('inserts into a %s', (_, parent) => {
    const next = valid(insertBlock(full, { block: para('n1'), at: { parent } }));
    expect(blockOf(next, 'n1')).toEqual(para('n1'));
  });

  test.each<[string, Parent]>([
    ['canvas', { block: 'p6' }],
    ['overlay', { section: 's1', area: 'overlay' }],
    ['underlay', { section: 's1', area: 'underlay' }],
  ])('needs a frame in a %s', (_, parent) => {
    const args = { block: para('n1'), at: { parent } };
    fails('command.frame_required', () => insertBlock(full, args));
    const next = valid(insertBlock(full, { ...args, frame, pushDown: true }));
    expect(survey(next).blocks.get('n1')?.trail.at(-1)).toBe('block');
  });

  test('places a block next to a canvas item', () => {
    const next = insertBlock(full, { block: para('n1'), at: { before: 'c3' }, frame });
    const canvas = blockOf(valid(next), 'p6') as Extract<Block, { t: 'canvas' }>;
    expect(canvas.children.map((item) => item.block.id)).toEqual(['n1', 'c3']);
  });

  test('rejects bad input', () => {
    const at = { parent: { section: 's1' } };
    fails('command.duplicate_id', () => insertBlock(base, { block: para('b1'), at }));
    fails('command.duplicate_id', () => insertBlock(base, { block: para('s1'), at }));
    fails('command.duplicate_id', () =>
      insertBlock(base, {
        block: { id: 'n1', t: 'stack', children: [para('n2'), para('n2')] },
        at,
      }),
    );
    fails('command.invalid_value', () =>
      insertBlock(base, { block: { id: 'n1', t: 'paragraph' } as Block, at }),
    );
    fails('command.frame_not_allowed', () => insertBlock(base, { block: para('n1'), at, frame }));
    fails('command.invalid_value', () =>
      insertBlock(full, {
        block: para('n1'),
        at: { parent: { block: 'p6' } },
        frame: { ...frame, w: -1 },
      }),
    );
    fails('command.unknown_target', () =>
      insertBlock(base, { block: para('n1'), at: { after: 'nope' } }),
    );
    fails('command.unknown_target', () =>
      insertBlock(base, { block: para('n1'), at: { parent: { component: 'toString' } } }),
    );
    fails('command.invalid_position', () =>
      insertBlock(base, { block: para('n1'), at: { parent: { section: 's1' }, index: 3 } }),
    );
    // Covered by a merge, outside the table, and not a container.
    for (const parent of [
      { block: 'p3', row: 0, column: 1 },
      { block: 'p3', row: 9, column: 0 },
      { block: 'p2', item: 4 },
      { block: 'p1' },
      { block: 'p4', slot: 'else' as const },
      { section: 's1', area: 'header' } as unknown as Parent,
    ]) {
      fails('command.invalid_position', () =>
        insertBlock(full, { block: para('n1'), at: { parent } }),
      );
    }
  });

  test('keeps the depth limit', () => {
    let block: Block = para('deep0');
    for (let i = 1; i < LIMITS.blockDepth; i++) {
      block = { id: `deep${i}`, t: 'stack', children: [block] };
    }
    const next = insertBlock(base, { block, at: { parent: { section: 's1' } } });
    valid(next);
    // The innermost block is at the limit: nothing can go deeper.
    fails('command.invalid_value', () => wrapInStack(next, { ids: ['deep0'], stackId: 'n2' }));
    fails('command.invalid_value', () => wrapInStack(next, { ids: [block.id], stackId: 'n2' }));
  });
});

describe('updateBlock', () => {
  test('sets and removes properties', () => {
    const next = updateBlock(base, { id: 'b2', set: { headerRows: 2 }, unset: ['binding'] });
    expect(blockOf(valid(next), 'b2')).toMatchObject({ headerRows: 2 });
    expect(blockOf(next, 'b2')).not.toHaveProperty('binding');
  });

  test('may keep or drop the IDs inside the block', () => {
    const next = updateBlock(full, { id: 'p16', set: { children: [para('n1')] } });
    expect(blockOf(valid(next), 'n1')).toBeDefined();
    valid(updateBlock(next, { id: 'p16', set: { when: 'total > 1' } }));
  });

  test('rejects bad changes', () => {
    fails('command.invalid_value', () => updateBlock(base, { id: 'b1', set: { id: 'x' } }));
    fails('command.invalid_value', () => updateBlock(base, { id: 'b1', unset: ['t'] }));
    fails('command.invalid_value', () => updateBlock(base, { id: 'b1', unset: ['runs'] }));
    fails('command.invalid_value', () => updateBlock(base, { id: 'b1', set: { nope: 1 } }));
    fails('command.duplicate_id', () =>
      updateBlock(full, { id: 'p16', set: { children: [para('p1')] } }),
    );
    fails('command.unknown_target', () => updateBlock(base, { id: 'nope', set: {} }));
  });
});

describe('moveBlock', () => {
  test('moves within a list, counting the index without the block', () => {
    const next = moveBlock(base, { id: 'b1', to: { parent: { section: 's1' }, index: 1 } });
    expect(bodyIds(valid(next))).toEqual(['b2', 'b1']);
    expect(bodyIds(moveBlock(next, { id: 'b1', to: { before: 'b2' } }))).toEqual(['b1', 'b2']);
  });

  test('adds a frame going to a canvas and drops it coming back', () => {
    const to = { parent: { block: 'p6' } };
    fails('command.frame_required', () => moveBlock(full, { id: 'p1', to }));
    const on = valid(moveBlock(full, { id: 'p1', to, frame }));
    const off = valid(moveBlock(on, { id: 'p1', to: { after: 'p2' } }));
    expect(blockOf(off, 'p1')).toBe(blockOf(full, 'p1'));
  });

  test('keeps the frame between canvases', () => {
    const next = valid(
      moveBlock(full, { id: 'c3', to: { parent: { section: 's1', area: 'overlay' } } }),
    );
    expect(next.sections[0]?.overlay).toEqual([
      { frame: { x: 0, y: 0, w: 10, h: 10 }, block: blockOf(full, 'c3') },
    ]);
  });

  test('rejects a move into itself', () => {
    for (const to of [{ before: 'p4' }, { after: 'p4' }, { parent: { block: 'p4' } }]) {
      fails('command.invalid_position', () => moveBlock(full, { id: 'p4', to }));
    }
    fails('command.invalid_position', () =>
      moveBlock(full, { id: 'p2', to: { parent: { block: 'p2', item: 0 } } }),
    );
  });
});

describe('wrapInStack', () => {
  test('wraps neighbours given in any order', () => {
    const next = valid(wrapInStack(base, { ids: ['b2', 'b1'], stackId: 'n1', props: { gap: 6 } }));
    expect(next.sections[0]?.body).toEqual([
      { id: 'n1', t: 'stack', gap: 6, children: base.sections[0]?.body as Block[] },
    ]);
  });

  test('keeps the frame of a canvas item', () => {
    const next = valid(wrapInStack(full, { ids: ['c3'], stackId: 'n1' }));
    const canvas = blockOf(next, 'p6') as Extract<Block, { t: 'canvas' }>;
    expect(canvas.children[0]?.frame).toEqual({ x: 0, y: 0, w: 10, h: 10 });
    expect(canvas.children[0]?.block.id).toBe('n1');
  });

  test('rejects blocks that are not neighbours', () => {
    for (const ids of [[], ['p1', 'p3'], ['p1', 'c4'], ['p1', 'p1']]) {
      fails('command.invalid_position', () => wrapInStack(full, { ids, stackId: 'n1' }));
    }
    fails('command.duplicate_id', () => wrapInStack(base, { ids: ['b1'], stackId: 'b2' }));
    fails('command.duplicate_id', () => wrapInStack(base, { ids: ['b1'], stackId: 'b1' }));
  });
});

describe('setRunMarks', () => {
  const target = { block: 'b1' };

  test('splits text and marks fields inside the range', () => {
    const next = setRunMarks(base, { target, from: 3, to: 9, marks: { bold: true } });
    expect(runsOf(valid(next), 'b1')).toEqual([
      { r: 'text', text: 'Inv' },
      { r: 'text', text: 'oice ', marks: { bold: true } },
      { r: 'field', path: 'invoice.number', marks: { bold: true } },
    ]);
  });

  test('removing the marks merges the text again', () => {
    const bold = setRunMarks(base, { target, from: 1, to: 4, marks: { bold: true } });
    const plain = setRunMarks(bold, { target, from: 0, to: 9, marks: { bold: null } });
    expect(plain).toEqual(base);
  });

  test('changes nothing for an empty range', () => {
    expect(setRunMarks(base, { target, from: 2, to: 2, marks: { bold: true } })).toBe(base);
  });

  test('rejects bad ranges and marks', () => {
    for (const [from, to] of [
      [-1, 2],
      [0, 10],
      [3, 2],
      [0.5, 2],
    ] as const) {
      fails('command.invalid_range', () =>
        setRunMarks(base, { target, from, to, marks: { bold: true } }),
      );
    }
    fails('command.invalid_value', () =>
      setRunMarks(base, { target, from: 0, to: 1, marks: { color: 'red' } }),
    );
    fails('command.invalid_position', () =>
      setRunMarks(base, { target: { block: 'b2' }, from: 0, to: 0, marks: {} }),
    );
    const emoji = insertBlock(base, { block: para('n1', 'a😀'), at: { after: 'b2' } });
    fails('command.invalid_range', () =>
      setRunMarks(emoji, { target: { block: 'n1' }, from: 2, to: 3, marks: { bold: true } }),
    );
  });
});

describe('insertField', () => {
  test('splits text around the field', () => {
    const next = insertField(base, { target: { block: 'b1' }, at: 3, path: 'a', format: 'number' });
    expect(runsOf(valid(next), 'b1').slice(0, 3)).toEqual([
      { r: 'text', text: 'Inv' },
      { r: 'field', path: 'a', format: 'number' },
      { r: 'text', text: 'oice ' },
    ]);
  });

  test('writes into captions and table columns', () => {
    const caption = valid(
      insertField(full, { target: { block: 'p1', part: 'caption' }, at: 0, path: 'a' }),
    );
    expect(blockOf(caption, 'p1').caption?.runs).toEqual([{ r: 'field', path: 'a' }]);
    for (const part of ['header', 'footer'] as const) {
      const next = valid(
        insertField(base, { target: { block: 'b2', part, column: 0 }, at: 0, path: 'a' }),
      );
      const table = blockOf(next, 'b2') as Extract<Block, { t: 'table' }>;
      expect(table.columns[0]?.[part]?.[0]).toEqual({ r: 'field', path: 'a' });
    }
    valid(
      insertField(full, { target: { block: 'p3', part: 'cell', column: 0 }, at: 0, path: 'a' }),
    );
  });

  test('rejects bad targets and fields', () => {
    const at =
      (target: Parameters<typeof insertField>[1]['target'], path = 'a') =>
      () =>
        insertField(base, { target, at: 0, path });
    fails('command.invalid_value', at({ block: 'b1' }, ''));
    fails('command.invalid_position', at({ block: 'b1', part: 'caption' }));
    fails('command.invalid_position', at({ block: 'b2', part: 'header', column: 5 }));
    // The column is bound to a path.
    fails('command.invalid_position', at({ block: 'b2', part: 'cell', column: 0 }));
  });
});
