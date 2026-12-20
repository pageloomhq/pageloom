import { describe, expect, test } from 'bun:test';
import { type Block, build, type JsonValue } from '@pageloom/core';
import { render, runsOf } from './testing';

const { paragraph, field, text } = build;
const use = (id: string, ref: string, extra: object = {}) =>
  ({ id, t: 'component', ref, ...extra }) as never as Block;
const repeat = (children: Block[]) =>
  ({ id: 'r', t: 'repeat', binding: 'rows', children }) as never as Block;
const lay = (body: Block[], components: Record<string, Block[]>, data: JsonValue = {}) =>
  render(body, data, 600, {}, undefined, components);
const shown = async (...args: Parameters<typeof lay>) =>
  runsOf(await lay(...args)).map((run) => run.text);
const ids = async (...args: Parameters<typeof lay>) =>
  (await lay(...args)).pages.flatMap((page) => page.content.map((fragment) => fragment.box.id));

const name = { name: [paragraph([field('name')], { id: 'n' })] };

describe('components', () => {
  test('show their blocks where they are used, each use with IDs of its own', async () => {
    const body = [use('a', 'name'), use('b', 'name')];
    expect(await shown(body, name, { name: 'N' })).toEqual(['N', 'N']);
    expect(await ids(body, name, { name: 'N' })).toEqual(['n@a', 'n@b']);
  });

  test('read the data where they are used, such as the item of a repeat', async () => {
    const rows = [{ name: 'x' }, { name: 'y' }];
    const body = [repeat([use('a', 'name')])];
    expect(await shown(body, name, { rows })).toEqual(['x', 'y']);
    expect(await ids(body, name, { rows })).toEqual(['n~0@a', 'n~1@a']);
  });

  test('use one another and hold conditions and repeats', async () => {
    const components = {
      outer: [use('in', 'rows')],
      rows: [repeat([use('one', 'name')])],
      ...name,
    };
    const rows = [{ name: 'x' }, { name: 'y' }];
    const body = [use('a', 'outer'), use('b', 'outer')];
    expect(await shown(body, components, { rows })).toEqual(['x', 'y', 'x', 'y']);
    expect(new Set(await ids(body, components, { rows })).size).toBe(4);
  });

  test('link within the same use, and from outside to the first', async () => {
    const section = {
      section: [
        paragraph([text('see', { link: '#end' })], { id: 'see' }),
        paragraph('end', { id: 'end' }),
      ],
    };
    const out = paragraph([text('one', { link: '#end' }), text('use', { link: '#b' })], {
      id: 'out',
    });
    const result = await lay([out, use('a', 'section'), use('b', 'section')], section);
    const targets = result.displayLists.flatMap((list) =>
      list.commands.flatMap((c) =>
        c.op === 'link' && 'blockId' in c.target ? [c.target.blockId] : [],
      ),
    );
    expect(targets).toEqual(['end@a', 'see@b', 'end@a', 'end@b']);
  });

  test('refuse settings on a use, and a block type unknown in one that is hidden', async () => {
    await expect(lay([use('a', 'name', { keepTogether: true })], name)).rejects.toThrow(
      'a.keepTogether',
    );
    await expect(lay([use('a', 'name', { breakBefore: 'page' })], name)).rejects.toThrow(
      'a.breakBefore',
    );
    const codes = {
      code: [{ id: 'q', t: 'address', binding: 'x', lines: 'auto' } as never as Block],
    };
    const hidden = { id: 'c', t: 'if', when: 'false', children: [use('a', 'code')] };
    await expect(lay([hidden as never as Block], codes)).rejects.toThrow('template.block_type');
  });

  test('work in headers and footers', async () => {
    const settings = { header: { default: [use('h', 'name')] } };
    const result = await render(
      [paragraph('body', { id: 'p' })],
      { name: 'Head' },
      600,
      settings,
      undefined,
      name,
    );
    expect(runsOf(result).map((run) => run.text)).toEqual(['Head', 'body']);
  });
});
