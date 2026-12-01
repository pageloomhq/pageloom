import { expect, test } from 'bun:test';
import { nearestFace } from './face';

const normal = (...weights: number[]) =>
  weights.map((weight) => ({ weight, style: 'normal' as const }));

test.each([
  // Wanted, available, chosen.
  [400, [300, 400, 700], 400],
  [400, [300, 500, 700], 500],
  [400, [300, 600], 300],
  [400, [600, 900], 600],
  [500, [400, 600], 400],
  [450, [500, 400], 500],
  [300, [200, 400], 200],
  [300, [400, 700], 400],
  [700, [600, 800], 800],
  [700, [400, 600], 600],
  [900, [100], 100],
])('weight %i from %p is %i', (weight, available, chosen) => {
  const found = nearestFace(normal(...available), { weight, style: 'normal' });
  expect(found?.weight).toBe(chosen);
});

test('takes the style before the weight, and the other style if it must', () => {
  const faces = [
    { weight: 700, style: 'normal' as const },
    { weight: 400, style: 'italic' as const },
  ];
  expect(nearestFace(faces, { weight: 700, style: 'italic' })?.weight).toBe(400);
  expect(nearestFace(faces.slice(0, 1), { weight: 400, style: 'italic' })?.style).toBe('normal');
  expect(nearestFace([], { weight: 400, style: 'normal' })).toBeUndefined();
});
