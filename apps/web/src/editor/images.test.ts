import { describe, expect, test } from 'bun:test';
import { draggedWidth, MIN_PICTURE } from './images';

describe('picture handles', () => {
  test('a centred picture grows by twice the move; one at a side by the move', () => {
    expect(draggedWidth(100, 10, 'right', true, 400)).toBe(120);
    expect(draggedWidth(100, 10, 'left', true, 400)).toBe(80);
    expect(draggedWidth(100, -10, 'left', false, 400)).toBe(110);
  });

  test('never narrower than the least, nor wider than the column', () => {
    expect(draggedWidth(100, -500, 'right', false, 400)).toBe(MIN_PICTURE);
    expect(draggedWidth(100, 500, 'right', true, 400)).toBe(400);
  });
});
