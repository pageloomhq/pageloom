import { describe, expect, test } from 'bun:test';
import { type Block, build } from '@pageloom/core';
import { layoutDocument } from '@pageloom/engine';
import { builtinPlugins } from './registry';
import { render, resources } from './testing';

const para = (id: string, extra: object = {}) =>
  ({ ...build.paragraph(id, { id }), ...extra }) as Block;
const brk = (id: string, ifLessThan?: number) =>
  build.block({ t: 'pageBreak', id, ...(ifLessThan !== undefined && { ifLessThan }) }) as Block;
const shown = (result: Awaited<ReturnType<typeof render>>) =>
  result.pages.map((page) => page.content.map((found) => found.box.id));

describe('page breaks', () => {
  test('a pageBreak block starts a new page, and one at the end or doubled makes no empty page', async () => {
    expect(shown(await render([para('a'), brk('x'), para('b')]))).toEqual([['a'], ['b']]);
    expect(shown(await render([para('a'), brk('x'), brk('y'), para('b')]))).toEqual([['a'], ['b']]);
    expect(shown(await render([para('a'), brk('x')]))).toEqual([['a']]);
    expect(shown(await render([brk('x'), para('a')]))).toEqual([['a']]);
  });

  test('breaks only if less than the room asked for is left', async () => {
    // A line is about 17 points: a page of 600 has a lot of room left after one paragraph.
    expect(shown(await render([para('a'), brk('x', 100), para('b')]))).toEqual([['a', 'b']]);
    const result = await render([para('a'), brk('x', 590), para('b')]);
    expect(shown(result)).toEqual([['a'], ['b']]);
    expect(result.trace[0]?.reason).toBe('break-if-less-than');
  });

  test('any block can ask for the break, and for an odd or even page', async () => {
    expect(shown(await render([para('a'), para('b', { breakBefore: 'page' })]))).toEqual([
      ['a'],
      ['b'],
    ]);
    const odd = await render([para('a'), para('b', { breakBefore: 'oddPage' })]);
    expect(shown(odd)).toEqual([['a'], [], ['b']]);
    // The blank page is a page of the document, drawn and counted, with its reason in the trace.
    expect(odd.displayLists).toHaveLength(3);
    expect(odd.trace.map((found) => found.reason)).toEqual(['break-before', 'blank-page']);
    expect(shown(await render([para('a'), para('b', { breakBefore: 'evenPage' })]))).toEqual([
      ['a'],
      ['b'],
    ]);
    expect(shown(await render([para('a', { breakAfter: 'oddPage' }), para('b')]))).toEqual([
      ['a'],
      [],
      ['b'],
    ]);
    // A block that is conditionally moved to the next page when too little is left.
    const conditional = await render([para('a'), para('b', { breakBeforeIfLessThan: 590 })]);
    expect(shown(conditional)).toEqual([['a'], ['b']]);
  });

  test('a column break waits for columns', async () => {
    await expect(render([para('a'), para('b', { breakBefore: 'column' })])).rejects.toThrow(
      'breakBefore',
    );
  });
});

describe('empty sections', () => {
  const section = (id: string, body: Block[], more: object = {}) =>
    build.section(body, { id, ...more } as never);
  const lay = (sections: ReturnType<typeof build.section>[]) =>
    layoutDocument(
      build.template(sections, { fonts: [{ id: 'body', family: 'Noto Sans', source: 'builtin' }] }),
      {},
      { plugins: builtinPlugins, resources },
    );

  test('make no page, unless the document would have none', async () => {
    const one = await lay([section('a', [para('p')]), section('b', [])]);
    expect(one.pages).toHaveLength(1);
    const middle = await lay([
      section('a', [para('p')]),
      section('b', []),
      section('c', [para('q')]),
    ]);
    expect(middle.pages.map((page) => page.index)).toEqual([0, 1]);
    const none = await lay([section('a', []), section('b', [])]);
    expect(none.pages).toHaveLength(1);
  });

  test('keep a page when they have a header or a footer to show', async () => {
    const header = { header: { default: [para('h')] }, footer: {} };
    const result = await lay([section('a', [para('p')]), section('b', [], header)]);
    expect(result.pages).toHaveLength(2);
  });
});
