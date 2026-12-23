import { expect, test } from 'bun:test';
import { fitZoom, wheelTravel, wheelZoom } from './use-zoom';

test('a pinch follows the fingers and comes back to where it was', () => {
  expect(wheelZoom(1, -10)).toBeGreaterThan(1);
  expect(wheelZoom(wheelZoom(1, -10), 10)).toBeCloseTo(1);
});

test('a notch of a mouse wheel is a step, whatever its size or unit', () => {
  expect(wheelTravel(120, false)).toBe(15);
  expect(wheelTravel(-3, true)).toBe(-15);
  expect(wheelTravel(4, false)).toBe(4);
});

test('a page fits the room for it, never wider', () => {
  const zoom = fitZoom(595, 700);
  expect(zoom).toBe(0.88);
  expect((595 * 4 * zoom) / 3).toBeLessThanOrEqual(700);
});
