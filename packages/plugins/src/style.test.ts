import { describe, expect, test } from 'bun:test';
import { type Block, build } from '@pageloom/core';
import { render, runsOf } from './testing';

const { paragraph, text } = build;
const red = '#ff0000';
const rules = (...found: [when: string, style: object][]) =>
  found.map(([when, style]) => ({ when, style }));
const styled = (styleWhen: object[], extra: object = {}, id = 'p') =>
  ({ ...paragraph('x', { id }), styleWhen, ...extra }) as never as Block;
const sizes = async (...args: Parameters<typeof render>) =>
  runsOf(await render(...args)).map((run) => run.size);

describe('styleWhen', () => {
  test('changes the style where its condition holds', async () => {
    const block = styled(rules(['total > 100', { size: 20, color: red }]));
    const [large] = runsOf(await render([block], { total: 500 }));
    expect(large?.size).toBe(20);
    expect(large?.color).toEqual({ kind: 'solid', color: [1, 0, 0] });
    expect(await sizes([block], { total: 5 })).toEqual([11]);
    expect(await sizes([styled(rules(['note', { size: 20 }]))], { note: null })).toEqual([11]);
  });

  test('applies each rule that holds, a later one over an earlier', async () => {
    const block = styled(
      rules(['true', { size: 20, color: red }], ['false', { size: 30 }], ['true', { size: 14 }]),
    );
    const [run] = runsOf(await render([block]));
    expect(run?.size).toBe(14);
    expect(run?.color).toEqual({ kind: 'solid', color: [1, 0, 0] });
  });

  test('leaves marks as the last word', async () => {
    const marked = {
      ...paragraph([text('a', { size: 9 }), text('b')], { id: 'p' }),
      styleWhen: rules(['true', { size: 20 }]),
    } as never as Block;
    expect(await sizes([marked])).toEqual([9, 20]);
  });

  test('is decided by each item of a repeat, and may use computed values', async () => {
    const block = styled(rules(['n > $root.limit', { size: 20 }]));
    const repeat = { id: 'r', t: 'repeat', binding: 'rows', children: [block] } as never as Block;
    const rows = [{ n: 1 }, { n: 9 }, { n: 2 }];
    expect(await sizes([repeat], { rows }, 600, {}, { limit: '5' })).toEqual([11, 20, 11]);
  });

  test('works in headers', async () => {
    const header = { default: [styled(rules(['draft', { size: 20 }]), {}, 'h')] };
    const found = await sizes([paragraph('y', { id: 'y' })], { draft: true }, 600, { header });
    expect(found).toContain(20);
  });

  test('refuses what it cannot set or decide, whether or not it holds', async () => {
    const unset = styled(
      rules(['false', { outline: { width: 1, paint: { kind: 'solid', color: '#000000' } } }]),
    );
    await expect(render([unset])).rejects.toThrow('outline');
    const number = styled(rules(['1', { size: 20 }]));
    await expect(render([number])).rejects.toThrow('p.styleWhen[0].when');
    await expect(render([styled(rules(['missing', {}]))])).rejects.toThrow('data.required');
  });
});
