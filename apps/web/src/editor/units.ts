// Units the studio shows: the model is always in points (CLAUDE.md), the person picks mm, inches or points.
import { PAGE_PRESETS } from '@pageloom/core';

export type Unit = 'mm' | 'in' | 'pt';

export const POINTS_PER: Record<Unit, number> = { mm: 72 / 25.4, in: 72, pt: 1 };

export const toUnit = (points: number, unit: Unit) => points / POINTS_PER[unit];
export const toPoints = (value: number, unit: Unit) => value * POINTS_PER[unit];

/** A value for a field: at most 2 decimals, no trailing zeros. */
export const showIn = (points: number, unit: Unit) =>
  String(Math.round(toUnit(points, unit) * 100) / 100);

export const PRESETS = PAGE_PRESETS as readonly string[];

/** The page setup dialog's limits (docs/design/pagination.md): sides of 51 mm, 25 mm of content. */
export const MIN_SIDE = toPoints(51, 'mm');
export const MIN_CONTENT = toPoints(25, 'mm');

export interface Tick {
  /** Points from the ruler's origin. */
  at: number;
  /** Major ticks carry a label. */
  major: boolean;
  label?: string;
}

/**
 * Ticks for a ruler `length` points long at `scale` CSS pixels per point: a major tick about every 50 px
 * or more, on a round number of the unit, with minor ticks between.
 */
export function rulerTicks(length: number, unit: Unit, scale: number): Tick[] {
  const steps: Record<Unit, number[]> = {
    mm: [1, 2, 5, 10, 20, 50, 100, 200],
    in: [0.125, 0.25, 0.5, 1, 2, 5],
    pt: [5, 10, 25, 50, 100, 200, 500],
  };
  const pxPerUnit = POINTS_PER[unit] * scale;
  const major =
    steps[unit].find((step) => step * pxPerUnit >= 50) ?? (steps[unit].at(-1) as number);
  const minorCount = unit === 'in' ? 8 : major >= 10 && String(major).startsWith('2') ? 4 : 5;
  const minor = major / minorCount;
  const ticks: Tick[] = [];
  const last = toUnit(length, unit);
  for (let i = 0; i * minor <= last + 1e-9 && ticks.length < 5000; i += 1) {
    const value = i * minor;
    const isMajor = i % minorCount === 0;
    ticks.push({
      at: toPoints(value, unit),
      major: isMajor,
      ...(isMajor && { label: String(Math.round(value * 1000) / 1000) }),
    });
  }
  return ticks;
}
