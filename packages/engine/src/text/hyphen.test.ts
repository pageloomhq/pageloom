// Soft hyphens: a line may end at one, and then shows a hyphen (adr/0024).
import { describe, expect, test } from 'bun:test';
import { join } from 'node:path';
import type { Paint } from '@pageloom/display-list';
import fc from 'fast-check';
import { createParagraph, type ParagraphSpan, type ParagraphStyle } from './paragraph';
import { type LoadedFont, loadFont } from './shape';

const assets = join(import.meta.dir, '../../../../assets/fonts');
const load = async (file: string) =>
  loadFont({ id: file, data: await Bun.file(join(assets, file)).bytes() });
const latin = await load('NotoSans-Regular.ttf');
const hebrew = await load('NotoSansHebrew-Regular.ttf');
const fonts: LoadedFont[] = [latin, hebrew];
const black: Paint = { kind: 'solid', color: [0, 0, 0] };
const red: Paint = { kind: 'solid', color: [1, 0, 0] };
const SHY = '­';

type Settings = Omit<ParagraphStyle, 'fonts' | 'size'>;
const set = (text: string, settings: Settings = {}) =>
  createParagraph(text, { fonts, size: 10, ...settings });
const widthOf = (text: string, settings?: Settings) => set(text, settings).maxWidth;
const place = (paragraph: ReturnType<typeof set>, width: number) =>
  paragraph.spans(width).map((line) => paragraph.place(line, { x: 0, y: 0, color: black }));
/** The hyphens added to a placed line: runs that stand for a soft hyphen alone. */
const added = (runs: ReturnType<typeof place>[number]) => runs.filter((run) => run.text === SHY);

describe('soft hyphen', () => {
  test('ends a line, which then shows a hyphen', () => {
    const paragraph = set(`hyphen${SHY}ation`);
    const width = widthOf('hyphen‐') + 0.5;
    expect(paragraph.lines(width)).toEqual([`hyphen${SHY}`, 'ation']);
    const [first = [], second = []] = place(paragraph, width);
    expect(added(first)).toHaveLength(1);
    expect(added(first)[0]?.x[0]).toBeCloseTo(widthOf('hyphen'), 1);
    expect(added(second)).toEqual([]);
    expect(paragraph.spans(width)[0]?.width).toBeCloseTo(widthOf('hyphen‐'), 1);
  });

  test('shows nothing where the line goes on', () => {
    const paragraph = set(`hyphen${SHY}ation`);
    expect(paragraph.maxWidth).toBeCloseTo(widthOf('hyphenation'), 2);
    expect(added(place(paragraph, 1000)[0] ?? [])).toEqual([]);
  });

  test('counts the hyphen in the narrowest width', () => {
    expect(set(`mmmm${SHY}ii`).minWidth).toBeCloseTo(widthOf('mmmm‐'), 1);
  });

  test('is passed over where the hyphen does not fit', () => {
    const text = `aa mmm${SHY}mmm${SHY}mmm`;
    const width = widthOf('aa mmm') + 0.1;
    expect(set(text).lines(width)).toEqual(['aa', `mmm${SHY}`, `mmm${SHY}`, 'mmm']);
  });

  test('is not needed where the whole word fits and the hyphen would not', () => {
    const text = `aa mmmm${SHY}i`;
    expect(set(text).lines(widthOf('aa mmmmi') + 0.1)).toEqual([`aa mmmm${SHY}i`]);
  });

  test('adds no hyphen after one, before a space or at the start of a word', () => {
    const hard = set(`well-${SHY}known`);
    const lines = place(hard, hard.minWidth);
    expect(lines).toHaveLength(2);
    expect(lines.flatMap(added)).toEqual([]);
    for (const text of [`ab${SHY} cd`, `ab ${SHY}cd`, `${SHY}abcd`, `abcd${SHY}`]) {
      const paragraph = set(text);
      expect(place(paragraph, paragraph.minWidth).flatMap(added)).toEqual([]);
    }
  });

  test.each(['\u00a0', '\u2003', '\u202f'])('adds no hyphen after the space %p', (space) => {
    const paragraph = set(`aaaa${space}${SHY}bcdef`);
    expect(place(paragraph, paragraph.minWidth).flatMap(added)).toEqual([]);
  });

  test.each(['\u2013', '\u2014'])('breaks after the dash %p without adding a hyphen', (dash) => {
    const paragraph = set(`abc${dash}${SHY}def`);
    const width = widthOf(`abc${dash}`) + 0.1;
    expect(paragraph.lines(width)).toEqual([`abc${dash}${SHY}`, 'def']);
    expect(place(paragraph, width).flatMap(added)).toEqual([]);
  });

  test('stretches a justified line to the full width with its hyphen', () => {
    const paragraph = set(`a b hyphen${SHY}ation`, { justify: true });
    const width = widthOf('a b hyphen‐') + 4;
    expect(paragraph.spans(width)[0]?.width).toBe(width);
    const hyphen = added(place(paragraph, width)[0] ?? [])[0];
    expect(hyphen?.x[0]).toBeCloseTo(width - widthOf('‐'), 1);
  });

  test('keeps the spacing before the hyphen, and gives it none after', () => {
    const spans: ParagraphSpan[] = [{ end: 6, fonts, size: 10, letterSpacing: 2 }];
    const paragraph = set(`abc${SHY}de`, { spans });
    const plain = widthOf('abc‐');
    expect(paragraph.spans(paragraph.minWidth)[0]?.width).toBeCloseTo(plain + 6, 1);
  });

  test('takes the colour of the letter before it', () => {
    const spans: ParagraphSpan[] = [
      { end: 3, fonts, size: 10, color: red },
      { end: 6, fonts, size: 10 },
    ];
    const paragraph = set(`abc${SHY}de`, { spans });
    expect(added(place(paragraph, paragraph.minWidth)[0] ?? [])[0]?.color).toEqual(red);
  });

  test('is not a place to break right-to-left text yet', () => {
    for (const settings of [{}, { direction: 'rtl' as const }]) {
      const paragraph = set(`שלום${SHY}עולם`, settings);
      expect(paragraph.lines(paragraph.minWidth)).toHaveLength(1);
    }
  });

  test('never makes a line too wide or loses text', () => {
    const word = fc
      .array(fc.constantFrom('i', 'mm', 'W', 'a'), { minLength: 1, maxLength: 5 })
      .map((parts) => parts.join(SHY));
    const text = fc.array(word, { minLength: 1, maxLength: 8 }).map((words) => words.join(' '));
    fc.assert(
      fc.property(text, fc.integer({ min: 0, max: 80 }), (text, extra) => {
        const paragraph = set(text);
        const width = paragraph.minWidth + extra;
        const lines = paragraph.spans(width);
        for (const line of lines) expect(line.width).toBeLessThanOrEqual(width + 0.01);
        expect(
          lines
            .map((line) => line.text)
            .join('')
            .replaceAll(' ', ''),
        ).toBe(text.replaceAll(' ', ''));
      }),
      { seed: 12, numRuns: 100 },
    );
  });
});
