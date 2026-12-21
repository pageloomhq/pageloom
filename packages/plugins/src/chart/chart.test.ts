import { describe, expect, test } from 'bun:test';
import type { Block } from '@pageloom/core';
import type { DisplayCommand } from '@pageloom/display-list';
import { render, runsOf } from '../testing';
import { axisText, niceAxis } from './index';

const chart = (kind: string, props: object = {}, id = 'c') =>
  ({ id, t: 'chart', kind, binding: 'sales', props }) as never as Block;
const sales = [
  { month: 'Jan', north: 10, south: 4 },
  { month: 'Feb', north: 25, south: 12 },
  { month: 'Mar', north: 18, south: -3 },
];
const pathsOf = (lists: { commands: DisplayCommand[] }[]) =>
  lists.flatMap((l) => l.commands.flatMap((c) => (c.op === 'path' ? [c] : [])));

describe('chart (adr/0178)', () => {
  test('a bar chart draws a bar for each value, its labels and a legend for two series', async () => {
    const result = await render(
      [chart('bar', { label: 'month', values: ['north', 'south'], names: ['North', 'South'] })],
      { sales },
    );
    const filled = pathsOf(result.displayLists).filter((p) => p.fill);
    // Six bars and two legend swatches.
    expect(filled).toHaveLength(8);
    const text = runsOf(result).map((r) => r.text);
    expect(text).toEqual(expect.arrayContaining(['Jan', 'Feb', 'Mar', 'North', 'South', '0']));
    // Everything stays in its box.
    for (const path of pathsOf(result.displayLists)) {
      for (const s of path.path.segments) {
        if (s[0] === 'Z') continue;
        expect(s[1]).toBeGreaterThanOrEqual(9.9);
        expect(s[1]).toBeLessThanOrEqual(210.1);
      }
    }
  });

  test('a line chart draws one stroke per series and a point per value', async () => {
    const result = await render([chart('line', { label: 'month', values: ['north'] })], { sales });
    const strokes = pathsOf(result.displayLists).filter((p) => p.stroke?.width === 1.5 && !p.fill);
    expect(strokes).toHaveLength(1);
    expect(strokes[0]?.path.segments).toHaveLength(3);
  });

  test('a pie draws a slice per item and refuses negative values', async () => {
    const result = await render([chart('pie', { label: 'month', values: ['north'] })], { sales });
    const slices = pathsOf(result.displayLists).filter((p) => p.stroke?.width === 0.75 && p.fill);
    expect(slices).toHaveLength(3);
    expect(runsOf(result).map((r) => r.text)).toEqual(expect.arrayContaining(['Jan', 'Mar']));
    await expect(
      render([chart('pie', { label: 'month', values: ['south'] })], { sales }),
    ).rejects.toThrow('negative');
  });

  test('refuses settings it does not know and malformed ones', async () => {
    expect(() => render([chart('donut')], { sales })).toThrow('line');
    for (const props of [
      { colour: '#000000' },
      { colors: ['red'] },
      { height: 5 },
      { values: [] },
      { min: 10, max: 2 },
    ]) {
      await expect(render([chart('bar', props)], { sales })).rejects.toThrow('chart');
    }
  });

  test('is a figure with a description', async () => {
    const result = await render(
      [chart('bar', { label: 'month', values: ['north'], alt: 'Sales by month' })],
      { sales },
    );
    const tags = result.displayLists[0]?.commands.filter((c) => c.op === 'beginTag');
    expect(
      tags?.some((t) => t.op === 'beginTag' && t.role === 'Figure' && t.alt === 'Sales by month'),
    ).toBe(true);
  });

  test('draws an empty chart before its list is in the data', async () => {
    const result = await render([chart('bar')], {});
    expect(pathsOf(result.displayLists).filter((p) => p.fill)).toHaveLength(0);
  });

  test('axes use round steps', () => {
    expect(niceAxis(0, 25)).toEqual({ low: 0, high: 30, step: 10 });
    expect(niceAxis(0, 18)).toEqual({ low: 0, high: 20, step: 5 });
    expect(niceAxis(-3, 25).low).toBeLessThanOrEqual(-3);
    expect(axisText(2.5)).toBe('2.5');
    expect(axisText(-0)).toBe('0');
    expect(axisText(1 / 3)).toBe('0.33');
  });
});

describe('stacked bars and axis formats (adr/0232)', () => {
  test('stacked bars stand on each other, negatives below zero, and the axis reaches the sums', async () => {
    const result = await render(
      [chart('bar', { label: 'month', values: ['north', 'south'], stacked: true, legend: false })],
      { sales },
    );
    const bars = pathsOf(result.displayLists).filter((p) => p.fill);
    // One bar per value: Feb's two parts share a left edge, one on top of the other.
    expect(bars).toHaveLength(6);
    const box = (i: number) => {
      const [m, , l] = bars[i]?.path.segments ?? [];
      return { x: m?.[1] as number, top: m?.[2] as number, bottom: l?.[2] as number };
    };
    const [febNorth, febSouth] = [box(2), box(3)];
    expect(febSouth.x).toBeCloseTo(febNorth.x, 6);
    expect(febSouth.bottom).toBeCloseTo(febNorth.top, 6);
    // Feb's stack is 37: the axis goes past it.
    const text = runsOf(result).map((r) => r.text);
    expect(text).toContain('40');
  });

  test('the axis shows its numbers in a format, and labels in theirs', async () => {
    const result = await render(
      [
        chart('bar', {
          label: 'day',
          values: ['share'],
          axisFormat: 'percent',
          labelFormat: { type: 'date', dateStyle: 'medium' },
        }),
      ],
      {
        sales: [
          { day: '2026-12-01', share: 0.25 },
          { day: '2026-12-02', share: 0.5 },
        ],
      },
    );
    const text = runsOf(result).map((r) => r.text);
    expect(text).toEqual(expect.arrayContaining(['0%', '40%', 'Dec 1, 2026']));
  });

  test('refuses stacking other kinds and formats an axis cannot show', async () => {
    await expect(render([chart('line', { stacked: true })], { sales })).rejects.toThrow(
      'Only bar charts stack.',
    );
    await expect(render([chart('bar', { axisFormat: 'date' })], { sales })).rejects.toThrow(
      'number, integer, currency or percent.',
    );
    await expect(
      render([chart('bar', { axisFormat: { type: 'currency' } })], { sales }),
    ).rejects.toThrow('currency code');
  });
});
