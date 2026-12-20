import { describe, expect, test } from 'bun:test';
import { lintTemplate } from '../lint/linter';
import type { Block, TemplateDocument } from '../model/types';
import { validateTemplate } from '../model/validate';
import {
  componentUses,
  createComponent,
  deleteComponent,
  detachComponent,
  renameComponent,
} from './components';
import { CommandError } from './error';

const para = (id: string, text = id): Block =>
  ({ id, t: 'paragraph', runs: [{ r: 'text', text }] }) as Block;

const doc = (body: Block[], components?: Record<string, Block[]>): TemplateDocument => ({
  formatVersion: 2,
  fonts: [{ id: 'body', family: 'Noto Sans', source: 'builtin' }],
  sections: [
    {
      id: 's',
      page: { size: 'A4', margins: { top: 36, right: 36, bottom: 36, left: 36 } },
      body,
    },
  ],
  ...(components && { components }),
});

const code = (run: () => unknown) => {
  try {
    run();
  } catch (error) {
    return (error as CommandError).code;
  }
  return 'none';
};

const counter = (prefix: string) => {
  let n = 0;
  return () => `${prefix}${++n}`;
};

describe('components', () => {
  test('a component is made of blocks side by side; an instance stands in their place', () => {
    const t = createComponent(doc([para('a'), para('b'), para('c'), para('d')]), {
      name: 'Letterhead',
      ids: ['c', 'b'],
      instanceId: 'i1',
    });
    expect(t.sections[0]?.body.map((b) => b.id)).toEqual(['a', 'i1', 'd']);
    expect(t.sections[0]?.body[1]).toEqual({
      id: 'i1',
      t: 'component',
      ref: 'Letterhead',
    } as Block);
    expect(t.components?.Letterhead?.map((b) => b.id)).toEqual(['b', 'c']);
    expect(validateTemplate(t).ok).toBe(true);
    expect(lintTemplate(t).filter((i) => i.severity === 'error')).toEqual([]);
  });

  test('refuses blocks apart, a taken or empty name, and a used instance ID', () => {
    const t = doc([para('a'), para('b'), para('c')], { Taken: [para('x')] });
    expect(code(() => createComponent(t, { name: 'N', ids: ['a', 'c'], instanceId: 'i' }))).toBe(
      'command.invalid_position',
    );
    expect(code(() => createComponent(t, { name: 'Taken', ids: ['a'], instanceId: 'i' }))).toBe(
      'command.duplicate_id',
    );
    for (const name of ['', ' padded', 'x'.repeat(61), 'a\nb']) {
      expect(code(() => createComponent(t, { name, ids: ['a'], instanceId: 'i' }))).toBe(
        'command.invalid_value',
      );
    }
    expect(code(() => createComponent(t, { name: 'N', ids: ['a'], instanceId: 'c' }))).toBe(
      'command.duplicate_id',
    );
    expect(code(() => createComponent(t, { name: 'N', ids: ['nope'], instanceId: 'i' }))).toBe(
      'command.unknown_target',
    );
  });

  test('a block inside a container becomes a component there', () => {
    const t = createComponent(
      doc([{ id: 'st', t: 'stack', children: [para('a'), para('b')] } as Block]),
      { name: 'Inner', ids: ['b'], instanceId: 'i' },
    );
    const stack = t.sections[0]?.body[0] as unknown as { children: Block[] };
    expect(stack.children.map((b) => b.id)).toEqual(['a', 'i']);
  });

  test('uses are counted, including instances inside other components', () => {
    const t = doc(
      [
        { id: 'i1', t: 'component', ref: 'A' } as Block,
        { id: 'i2', t: 'component', ref: 'B' } as Block,
      ],
      { A: [para('a')], B: [{ id: 'i3', t: 'component', ref: 'A' } as Block], C: [para('c')] },
    );
    expect(componentUses(t)).toEqual(
      new Map([
        ['A', ['i1', 'i3']],
        ['B', ['i2']],
        ['C', []],
      ]),
    );
  });

  test('renaming follows every instance and keeps the order of components', () => {
    const t = renameComponent(
      doc([{ id: 'i1', t: 'component', ref: 'A' } as Block], {
        A: [para('a')],
        B: [{ id: 'i2', t: 'component', ref: 'A' } as Block],
      }),
      { from: 'A', to: 'Header' },
    );
    expect(Object.keys(t.components ?? {})).toEqual(['Header', 'B']);
    expect(componentUses(t).get('Header')).toEqual(['i1', 'i2']);
    expect(code(() => renameComponent(t, { from: 'Header', to: 'B' }))).toBe(
      'command.duplicate_id',
    );
    expect(code(() => renameComponent(t, { from: 'Nope', to: 'X' }))).toBe(
      'command.unknown_target',
    );
  });

  test('a component in use cannot be deleted; one unused can', () => {
    const t = doc([{ id: 'i1', t: 'component', ref: 'A' } as Block], { A: [para('a')], B: [] });
    expect(code(() => deleteComponent(t, { name: 'A' }))).toBe('command.invalid_position');
    expect(Object.keys(deleteComponent(t, { name: 'B' }).components ?? {})).toEqual(['A']);
  });

  test('detaching puts a copy with new IDs in place of the instance', () => {
    const t = doc([para('x'), { id: 'i1', t: 'component', ref: 'A' } as Block, para('y')], {
      A: [{ id: 'st', t: 'stack', children: [para('a'), para('b')] } as Block, para('c')],
    });
    const next = detachComponent(t, { id: 'i1', newId: counter('n') });
    const body = next.sections[0]?.body ?? [];
    expect(body.map((b) => b.id)).toEqual(['x', 'n1', 'n4', 'y']);
    expect((body[1] as { children: Block[] }).children.map((b) => b.id)).toEqual(['n2', 'n3']);
    // The component itself stays as it was.
    expect(next.components?.A).toBe(t.components?.A as Block[]);
    expect(code(() => detachComponent(t, { id: 'x', newId: counter('m') }))).toBe(
      'command.invalid_position',
    );
    expect(code(() => detachComponent(t, { id: 'i1', newId: () => 'x' }))).toBe(
      'command.duplicate_id',
    );
  });

  test('commands leave their input as it was', () => {
    const t = doc([para('a'), para('b')]);
    const before = JSON.stringify(t);
    createComponent(t, { name: 'N', ids: ['a'], instanceId: 'i' });
    expect(JSON.stringify(t)).toBe(before);
    expect(CommandError).toBeDefined();
  });
});
