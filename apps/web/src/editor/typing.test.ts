import { describe, expect, test } from 'bun:test';
import type { Run } from '@pageloom/core';
import { step } from './typing';

const runs: Run[] = [
  { r: 'text', text: 'Hi 👍🏽 there' },
  { r: 'field', path: 'name' },
  { r: 'text', text: 'e\u0301' },
];

describe('caret steps', () => {
  test('move by grapheme, never inside an emoji or between a letter and its accent', () => {
    expect(step(runs, 3, 1)).toBe(7);
    expect(step(runs, 7, -1)).toBe(3);
    // The field is one unit.
    expect(step(runs, 13, 1)).toBe(14);
    expect(step(runs, 14, 1)).toBe(16);
    expect(step(runs, 16, 1)).toBeNull();
    expect(step(runs, 0, -1)).toBeNull();
  });

  test('move by word', () => {
    expect(step(runs, 0, 1, true)).toBe(2);
    expect(step(runs, 13, -1, true)).toBe(8);
  });
});
