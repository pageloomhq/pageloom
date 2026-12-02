import { describe, expect, test } from 'bun:test';
import { join } from 'node:path';
import type { ResolvedStyle, TextContent } from '../contracts/text';
import { TextError } from './error';
import { createTextService } from './service';
import { loadFont } from './shape';

const file = join(import.meta.dir, '../../../../assets/fonts/NotoSans-Regular.ttf');
const font = loadFont({ id: 'latin', data: await Bun.file(file).bytes() });
const service = createTextService(() => [font]);

const style: ResolvedStyle = {
  font: 'f',
  weight: 400,
  italic: false,
  size: 10,
  color: { kind: 'solid', color: [0, 0, 0] },
  lineHeight: 1,
  letterSpacing: 0,
  align: 'start',
  direction: 'ltr',
};
const content = (text: string, change: Partial<ResolvedStyle> = {}): TextContent => {
  const own = { ...style, ...change };
  return { runs: [{ text, style: own }], style: own };
};

// Two lines at this width.
const two = content('alpha beta');
const WIDTH = 30;
const set = service.layout(two, WIDTH);
const tops = (valign?: 'top' | 'middle' | 'bottom', height = 100) =>
  service.layout(two, WIDTH, { height, ...(valign && { valign }) }).lines.map((line) => line.y);

describe('text in a box of a set height', () => {
  const free = 100 - set.height;
  const moved = (by: number) => set.lines.map((line) => line.y + by);

  test('stays at the top unless asked otherwise', () => {
    expect(set.lines).toHaveLength(2);
    expect(tops()).toEqual(moved(0));
    expect(tops('top')).toEqual(moved(0));
  });

  test('moves to the middle or the bottom', () => {
    expect(tops('middle')).toEqual(moved(free / 2));
    expect(tops('bottom')).toEqual(moved(free));
  });

  test('changes only where lines are, and reports the height of the text', () => {
    const boxed = service.layout(two, WIDTH, { height: 100, valign: 'bottom' });
    expect(boxed.height).toBe(set.height);
    expect(boxed.lines.map(({ y, ...line }) => line)).toEqual(
      set.lines.map(({ y, ...line }) => line),
    );
  });

  test('keeps text that does not fit at the top', () => {
    expect(tops('middle', set.height / 2)).toEqual(moved(0));
    expect(tops('bottom', 0)).toEqual(moved(0));
  });

  test('counts paragraph spacing as part of the text', () => {
    const spaced = content('alpha', { spaceBefore: 4, spaceAfter: 6 });
    const own = service.layout(spaced, 200);
    const boxed = service.layout(spaced, 200, { height: 100, valign: 'bottom' });
    expect((boxed.lines[0]?.y ?? 0) + (boxed.lines[0]?.height ?? 0) + 6).toBeCloseTo(100, 6);
    expect(boxed.height).toBe(own.height);
  });

  test('places empty text', () => {
    const empty = content('');
    const { height } = service.layout(empty, 200);
    const { lines } = service.layout(empty, 200, { height: 50, valign: 'bottom' });
    expect(lines.map((line) => line.y + line.height)).toEqual(lines.length ? [50] : []);
    expect(height).toBeLessThan(50);
  });

  test('refuses a height that is not a length', () => {
    for (const height of [-1, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(() => service.layout(two, WIDTH, { height })).toThrow(TextError);
    }
  });
});
