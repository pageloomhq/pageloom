// Center, right and decimal tab stops, and leaders (adr/0022, adr/0023).
import { describe, expect, test } from 'bun:test';
import { join } from 'node:path';
import type { TabStop } from '@pageloom/core';
import type { GlyphRun, Paint } from '@pageloom/display-list';
import fc from 'fast-check';
import type { ResolvedStyle } from '../contracts/text';
import { createParagraph, type ParagraphStyle } from './paragraph';
import { createTextService } from './service';
import { loadFont } from './shape';

const assets = join(import.meta.dir, '../../../../assets/fonts');
const load = async (file: string) =>
  loadFont({ id: file, data: await Bun.file(join(assets, file)).bytes() });
const fonts = [await load('NotoSans-Regular.ttf'), await load('NotoSansHebrew-Regular.ttf')];
const black: Paint = { kind: 'solid', color: [0, 0, 0] };
const at = { x: 0, y: 0, color: black };

const stop = (kind: TabStop['kind'], position: number, leader?: TabStop['leader']): TabStop => ({
  position,
  kind,
  ...(leader && { leader }),
});

/** A 10 pt paragraph with these stops. */
function set(text: string, stops: TabStop[], settings: Partial<ParagraphStyle> = {}) {
  const tabs = { stops, origin: 0 };
  const paragraph = createParagraph(text, { fonts, size: 10, tabs, ...settings });
  const lines = (width = 1000) => paragraph.spans(width);
  const place = (width = 1000) => lines(width).map((line) => paragraph.place(line, at));
  const leaders = (width = 1000) => lines(width).map((line) => paragraph.leaders(line, at));
  return { paragraph, lines, place, leaders };
}
const width = (text: string) => set(text, []).paragraph.maxWidth;
const places = (runs: GlyphRun[] = []) => runs.flatMap((run) => [...run.x]);
/** Where the first line ends. */
const end = (text: string, stops: TabStop[], room = 1000) =>
  set(text, stops).lines(room)[0]?.width as number;

describe('right stops', () => {
  test('end the text at the stop', () => {
    expect(end('a\tword', [stop('right', 100)])).toBeCloseTo(100, 3);
  });

  test('start text that does not fit where the text before ends', () => {
    const [line] = set('wwww\twwww', [stop('right', 40)]).place();
    expect(places(line)[4]).toBeCloseTo(places(set('wwwww', []).place()[0])[4] as number, 3);
  });

  test('hold a stop beyond the line at its end', () => {
    expect(end('a\tword', [stop('right', 500)], 120)).toBeCloseTo(120, 3);
  });

  test('take more words back towards the text before, then wrap', () => {
    const { paragraph, lines } = set('a\tone two three four', [stop('right', 80)]);
    expect(lines(80).length).toBe(2);
    expect(paragraph.lines(80).join(' ')).toBe('a\tone two three four');
    expect(lines(80).every((line) => line.width <= 80.01)).toBe(true);
  });

  test('measure positions from the box', () => {
    const tabs = { stops: [stop('right', 100)], origin: 20 };
    expect(set('a\tb', [], { tabs }).lines()[0]?.width).toBeCloseTo(80, 3);
  });
});

describe('center stops', () => {
  test('put the middle of the text on the stop', () => {
    const [line] = set('a\tword', [stop('center', 100)]).place();
    expect(places(line)[1]).toBeCloseTo(100 - width('word') / 2, 1);
  });

  test('keep the text within the line', () => {
    expect(end('a\twwwwww', [stop('center', 95)], 100)).toBeCloseTo(100, 3);
  });
});

describe('decimal stops', () => {
  const stops = [stop('decimal', 100)];
  const point = (text: string) => {
    const { place } = set(text, stops);
    const xs = places(place()[0]);
    return xs[text.indexOf('.') - 1] as number;
  };

  test('line up the first points', () => {
    for (const text of ['a\t1.5', 'a\t1234.25', 'a\t.5', 'a\t7.1.9', 'a\tAV.T']) {
      expect(point(text)).toBeCloseTo(100, 1);
    }
  });

  test('act as right stops without a point', () => {
    expect(end('a\t1234', stops)).toBeCloseTo(100, 3);
  });

  test('look only at their own field', () => {
    expect(end('a\t12\t3.5', [stop('decimal', 50), stop('left', 80)])).toBeCloseTo(
      80 + width('3.5'),
      1,
    );
  });

  test('keep the point in place with right-to-left text after the number', () => {
    const text = `a\t12.5 אב ${'word '.repeat(10)}`;
    const { place } = set(text, stops);
    const alone = places(set('a\t12.5', stops).place()[0]);
    expect(places(place()[0]).slice(0, alone.length)).toEqual(alone);
  });

  test('keep the point where it is as the line grows', () => {
    const text = 'a\t12.5 and a good many more words after the number';
    expect(places(set(text, stops).place()[0])[3]).toBeCloseTo(100, 1);
  });

  test('move left rather than pass the end of the line', () => {
    expect(end('a\t1.234567', stops, 110)).toBeCloseTo(110, 3);
  });
});

describe('justification after tabs', () => {
  const text = 'a\tb c wwwwwwwwwwwwwwwwwwww';

  test('leaves a line alone whose last tab aligns', () => {
    const { lines } = set(text, [stop('right', 60)], { justify: true });
    expect(lines(100)[0]?.width).toBeLessThan(100);
  });

  test('stretches after a left stop', () => {
    const { lines } = set(text, [stop('left', 40)], { justify: true });
    expect(lines(100)[0]?.width).toBe(100);
  });
});

describe('leaders', () => {
  const filled = (leader: TabStop['leader'], text = 'a\tb') =>
    set(text, [stop('right', 100, leader)]).leaders()[0] ?? [];

  test('are not drawn without being asked for', () => {
    expect(filled('none')).toEqual([]);
    expect(filled(undefined)).toEqual([]);
    expect(set('a\tb', []).leaders()).toEqual([[]]);
  });

  test('keep dots between the text on both sides', () => {
    const [dots] = filled('dot');
    expect(dots?.stroke.cap).toBe('round');
    expect(dots?.x).toBeGreaterThanOrEqual(width('a') + 2);
    expect((dots?.x as number) + (dots?.length as number)).toBeLessThanOrEqual(
      100 - width('b') - 2,
    );
  });

  test('line dots up from line to line', () => {
    const [first, second] = set('a\tb\nwwww\tb', [stop('right', 100, 'dot')]).leaders();
    for (const found of [first?.[0], second?.[0]]) {
      expect(((found?.x as number) / 3) % 1).toBeCloseTo(0, 6);
    }
  });

  test('draw whole dashes', () => {
    const [dashes] = filled('dash');
    const [on = 0, off = 0] = dashes?.stroke.dash ?? [];
    expect([on, off]).toEqual([3, 2]);
    expect((((dashes?.length as number) - on) / (on + off)) % 1).toBeCloseTo(0, 6);
  });

  test('fill the whole gap with a line', () => {
    const [line] = filled('line');
    expect(line?.x).toBeCloseTo(width('a'), 1);
    expect((line?.x as number) + (line?.length as number)).toBeCloseTo(100 - width('b'), 1);
    expect(line?.y).toBe(0);
  });

  test('draw nothing where there is no room', () => {
    expect(set('a\tb', [stop('left', 8, 'dot')]).leaders()).toEqual([[]]);
  });

  test('stay with the line of their tab when the text wraps', () => {
    const { leaders } = set('a\twwwwwwww', [stop('left', 60, 'dot')]);
    expect(leaders(80).map((line) => line.length)).toEqual([1, 0]);
  });
});

describe('aligned stops and leaders through the text service', () => {
  const style: ResolvedStyle = {
    font: 'latin',
    weight: 400,
    italic: false,
    size: 10,
    color: black,
    lineHeight: 1,
    letterSpacing: 0,
    align: 'start',
    direction: 'ltr',
  };
  const service = createTextService(() => fonts);
  const line = (paragraph: Partial<ResolvedStyle>) =>
    service.layout({ runs: [{ text: 'a\tb', style }], style: { ...style, ...paragraph } }, 200)
      .lines[0];

  test('puts leaders in the line box, from the box edge', () => {
    const tabStops = [stop('right', 150, 'line')];
    const found = line({ tabStops, indent: { start: 20 } });
    expect(found?.leaders?.[0]?.x).toBeCloseTo(20 + width('a'), 1);
    expect(found?.leaders?.[0]?.y).toBe(found?.baseline as number);
  });

  test('leaves them out of lines without any', () => {
    expect(line({})).not.toHaveProperty('leaders');
  });
});

describe('any mix of stops', () => {
  test('keeps all text, in order, within the width and the same each time', () => {
    const piece = fc.constantFrom('a', 'word', ' ', '\t', '\n', '.', '12', 'אב');
    const any = fc.record({
      position: fc.integer({ min: 0, max: 300 }),
      kind: fc.constantFrom(
        'left' as const,
        'center' as const,
        'right' as const,
        'decimal' as const,
      ),
      leader: fc.constantFrom('none' as const, 'dot' as const, 'dash' as const, 'line' as const),
    });
    fc.assert(
      fc.property(
        fc.array(piece, { maxLength: 40 }),
        fc.array(any, { maxLength: 4 }),
        fc.integer({ min: 40, max: 250 }),
        (pieces, given, room) => {
          const text = pieces.join('');
          const stops = [...given].sort((a, b) => a.position - b.position);
          const first = set(text, stops);
          const bare = (value: string) => value.replace(/[ \n]/g, '');
          expect(bare(first.paragraph.lines(room).join(''))).toBe(bare(text));
          for (const line of first.lines(room)) {
            if (first.paragraph.minWidth <= room) {
              expect(line.width).toBeLessThanOrEqual(room + 0.01);
            }
          }
          for (const runs of first.place(room)) {
            const found = places(runs);
            expect(found).toEqual([...found].sort((a, b) => a - b));
          }
          for (const found of first.leaders(room).flat()) expect(found.length).toBeGreaterThan(0);
          const again = set(text, stops);
          expect(again.place(room)).toEqual(first.place(room));
          expect(again.leaders(room)).toEqual(first.leaders(room));
        },
      ),
      { seed: 23, numRuns: 300 },
    );
  });
});
