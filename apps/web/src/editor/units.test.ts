import { describe, expect, test } from 'bun:test';
import { rulerTicks, showIn, toPoints, toUnit } from './units';

describe('units', () => {
  test('converts between points and the shown unit', () => {
    expect(toPoints(25.4, 'mm')).toBeCloseTo(72);
    expect(toUnit(72, 'in')).toBe(1);
    expect(showIn(56.6929, 'mm')).toBe('20');
    expect(showIn(10, 'pt')).toBe('10');
  });

  test('ruler ticks fall on round numbers with labels on major ticks', () => {
    const ticks = rulerTicks(595.28, 'mm', 4 / 3);
    const majors = ticks.filter((tick) => tick.major);
    expect(majors[0]).toMatchObject({ at: 0, label: '0' });
    // About 50 px or more between labels.
    const gap = (majors[1]?.at ?? 0) - (majors[0]?.at ?? 0);
    expect(gap * (4 / 3)).toBeGreaterThanOrEqual(50);
    expect(majors.every((tick) => Number(tick.label) % 10 === 0)).toBe(true);
    expect(ticks.at(-1)?.at).toBeLessThanOrEqual(595.28);
  });

  test('zooming in gives finer labels', () => {
    const near = rulerTicks(200, 'mm', 8).filter((tick) => tick.major);
    const far = rulerTicks(200, 'mm', 0.5).filter((tick) => tick.major);
    expect(near.length).toBeGreaterThan(far.length);
    const inches = rulerTicks(72, 'in', 4 / 3);
    expect(inches.filter((tick) => tick.major).map((tick) => tick.label)).toEqual(['0', '1']);
  });
});
