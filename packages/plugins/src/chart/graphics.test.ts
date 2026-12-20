import { describe, expect, test } from 'bun:test';
import type { Block } from '@pageloom/core';
import type { DisplayCommand } from '@pageloom/display-list';
import { render, runsOf } from '../testing';
import { changeText } from './graphics';

const graphic = (kind: string, binding: string, props: object = {}, id = 'g') =>
  ({ id, t: 'chart', kind, binding, props }) as never as Block;
const paths = (lists: { commands: DisplayCommand[] }[]) =>
  lists.flatMap((l) => l.commands.flatMap((c) => (c.op === 'path' ? [c] : [])));
const xs = (p: Extract<DisplayCommand, { op: 'path' }>) =>
  p.path.segments.flatMap((s) => (s[0] === 'Z' ? [] : [s[1]]));

describe('data graphics (adr/0179)', () => {
  test('a progress bar fills its share of the track and can show the percentage', async () => {
    const result = await render([graphic('progress', 'done', { showValue: true })], { done: 40 });
    const [track, bar] = paths(result.displayLists);
    const trackWidth = Math.max(...xs(track as never)) - Math.min(...xs(track as never));
    const barWidth = Math.max(...xs(bar as never)) - Math.min(...xs(bar as never));
    expect(barWidth / trackWidth).toBeCloseTo(0.4, 5);
    expect(runsOf(result).map((r) => r.text)).toContain('40%');
  });

  test('a sparkline draws one stroke through numbers or items, with a gap for nothing', async () => {
    const result = await render([graphic('sparkline', 'trend')], { trend: [3, 5, null, 4, 8] });
    const [line, dot] = paths(result.displayLists);
    expect(line?.path.segments.map((s) => s[0])).toEqual(['M', 'L', 'M', 'L']);
    expect(dot?.fill).toBeDefined();
    const items = await render([graphic('sparkline', 'trend', { values: ['v'] })], {
      trend: [{ v: 1 }, { v: 2 }],
    });
    expect(paths(items.displayLists)[0]?.path.segments).toHaveLength(2);
  });

  test('a rating fills whole and half stars, and is as wide as its stars', async () => {
    const result = await render([graphic('rating', 'score')], { score: 3.5 });
    const shapes = paths(result.displayLists);
    // Five grey stars, three gold and a half.
    expect(shapes).toHaveLength(9);
    expect(shapes[7]?.path.segments).toHaveLength(7);
    expect(Math.max(...shapes.flatMap((s) => xs(s)))).toBeLessThan(10 + 5 * 14 * 1.15);
  });

  test('a KPI shows its label, value and the change from the number it compares with', async () => {
    const result = await render(
      [graphic('kpi', 'revenue', { title: 'Revenue', compare: 'last' })],
      { revenue: 120, last: 100 },
    );
    const text = runsOf(result).map((r) => r.text);
    expect(text).toEqual(expect.arrayContaining(['Revenue', '120', '+20%']));
    expect(paths(result.displayLists)).toHaveLength(1);
    expect(changeText(80, 100)).toBe('−20%');
    expect(changeText(5, 0)).toBe('');
  });

  test('draws nothing for a number that is not there', async () => {
    const result = await render(
      [graphic('rating', 'score', {}, 'a'), graphic('sparkline', 'trend', {}, 'b')],
      {},
    );
    expect(paths(result.displayLists).filter((p) => p.fill)).toHaveLength(5);
  });
});
