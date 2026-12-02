import { describe, expect, test } from 'bun:test';
import { join } from 'node:path';
import type { ResolvedStyle, TextContent } from '../contracts/text';
import { TextError } from './error';
import { shrinkScale } from './fit';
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

describe('the search for a scale', () => {
  // Candidates are 20, 19.75, down to the floor, as scales of 20.
  const search = (largestThatFits: number, floor = 0.5) =>
    shrinkScale((scale) => scale * 20 <= largestThatFits, { largest: 20, floor }) * 20;

  test('keeps text that fits at its own size', () => {
    expect(search(25)).toBe(20);
  });

  test('takes the largest step that fits', () => {
    expect(search(19.9)).toBe(19.75);
    expect(search(13.1)).toBe(13);
    expect(search(10)).toBe(10);
  });

  test('stops at the floor, even between two steps', () => {
    expect(search(1)).toBe(10);
    expect(search(1, 0.504)).toBeCloseTo(10.08, 9);
    expect(search(10.1, 0.504)).toBeCloseTo(10.08, 9);
  });

  test('tries only a few sizes', () => {
    let tries = 0;
    shrinkScale(() => ++tries < 0, { largest: 1000, floor: 0.001 });
    expect(tries).toBeLessThan(3);
    tries = 0;
    shrinkScale((scale) => ++tries > 0 && scale <= 0.3, { largest: 1000, floor: 0.001 });
    expect(tries).toBeLessThan(16);
  });
});

describe('text that shrinks to fit its box', () => {
  const long = 'alpha beta gamma delta epsilon zeta eta theta iota kappa';
  const sized = (text: string, size: number) => content(text, { size });
  const fit = (text: TextContent, height: number, minSize = 4, width = 100) =>
    service.layout(text, width, { height, minSize });
  const sizes = (result: ReturnType<typeof fit>) =>
    [...new Set(result.lines.flatMap((line) => line.runs.map((run) => run.size)))].sort(
      (a, b) => a - b,
    );

  test('leaves text that fits as it is', () => {
    const text = sized(long, 10);
    expect(fit(text, 500)).toEqual(service.layout(text, 100, { height: 500 }));
    expect(fit(text, 500).scale).toBeUndefined();
  });

  test('takes the largest size, in quarter points, that fits', () => {
    const result = fit(sized(long, 20), 60);
    const [size = 0] = sizes(result);
    expect(result.height).toBeLessThanOrEqual(60);
    expect(size).toBeLessThan(20);
    expect((size * 4) % 1).toBeCloseTo(0, 6);
    expect(result.scale).toBeCloseTo(size / 20, 9);
    expect(service.layout(sized(long, size + 0.25), 100).height).toBeGreaterThan(60);
    expect(fit(sized(long, 20), 60)).toEqual(result);
  });

  test('stays at the minimum size and overflows from the top', () => {
    const result = service.layout(sized(long, 20), 100, {
      height: 10,
      valign: 'bottom',
      minSize: 8,
    });
    expect(sizes(result)).toEqual([8]);
    expect(result.height).toBeGreaterThan(10);
    expect(result.lines[0]?.y).toBe(0);
  });

  test('aligns the shrunk text', () => {
    const box = { height: 60, minSize: 4 };
    const top = service.layout(sized(long, 20), 100, box);
    const bottom = service.layout(sized(long, 20), 100, { ...box, valign: 'bottom' });
    expect(bottom.lines[0]?.y).toBeCloseTo(60 - top.height, 6);
  });

  test('shrinks a word that is wider than the box', () => {
    const word = sized('incomprehensibilities', 20);
    expect(() => service.layout(word, 100, { height: 100 })).toThrow(TextError);
    expect(fit(word, 100).scale).toBeLessThan(1);
    expect(() => fit(word, 100, 19)).toThrow(TextError);
  });

  test('scales runs together and keeps the smallest at the minimum or above', () => {
    const text = sized(long, 20);
    text.runs.push({ text: ' small print', style: { ...style, size: 10 } });
    expect(sizes(fit(text, 1, 8))).toEqual([8, 16]);
  });

  test('never shrinks text already at or below the minimum', () => {
    const result = fit(sized(long, 6), 1, 8);
    expect(sizes(result)).toEqual([6]);
    expect(result.scale).toBeUndefined();
  });

  test('stops before negative letter spacing becomes too tight', () => {
    const tight = content(long, { size: 20, letterSpacing: -2.5 });
    const [size, ...others] = sizes(fit(tight, 1));
    expect(size).toBeCloseTo(10, 6);
    expect(others).toEqual([]);
  });

  test('fits or is at the minimum, whatever the box', () => {
    let seed = 7;
    const random = (from: number, to: number) => {
      seed = (seed * 48271) % 2147483647;
      return from + (seed % (to - from + 1));
    };
    for (let i = 0; i < 40; i++) {
      const words = long.split(' ').slice(0, random(1, 10)).join(' ');
      const [size, width, height] = [random(8, 30), random(120, 240), random(5, 150)];
      const result = fit(sized(words, size), height, 6, width);
      if (result.height > height + 1e-6) expect(sizes(result)).toEqual([6]);
    }
  });

  test('refuses a minimum size that is not a size', () => {
    for (const minSize of [0, -1, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(() => fit(sized(long, 10), 100, minSize)).toThrow(TextError);
    }
  });
});
