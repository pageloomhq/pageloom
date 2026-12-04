import { describe, expect, test } from 'bun:test';
import { join } from 'node:path';
import type { Paint } from '@pageloom/display-list';
import type { LeaderLine } from '../contracts/layout';
import { createParagraph, type LinkSpan, type ParagraphSpan } from './paragraph';
import { loadFont } from './shape';
import { skipInk } from './skip-ink';

const assets = join(import.meta.dir, '../../../../assets/fonts');
const load = async (file: string) =>
  loadFont({ id: file, data: await Bun.file(join(assets, file)).bytes() });
const latin = await load('NotoSans-Regular.ttf');
const arabic = await load('NotoSansArabic-Regular.ttf');
const devanagari = await load('NotoSansDevanagari-Regular.ttf');
const fonts = [latin, arabic, devanagari];

const black: Paint = { kind: 'solid', color: [0, 0, 0] };
const red: Paint = { kind: 'solid', color: [1, 0, 0] };
type Part = [string, Partial<ParagraphSpan>?];
const under: Partial<ParagraphSpan> = { underline: true };

/** The glyphs and decorations of each line of a paragraph of 10 pt parts. */
function set(parts: Part[], width = 1000, direction: 'ltr' | 'rtl' = 'ltr', justify = false) {
  let end = 0;
  const spans = parts.map(([text, change]): ParagraphSpan => {
    end += text.length;
    return { end, fonts, size: 10, color: black, ...change };
  });
  const text = parts.map(([part]) => part).join('');
  const paragraph = createParagraph(text, { fonts, size: 10, direction, spans, justify });
  return paragraph.spans(width).map((line) => {
    const decorations: LeaderLine[] = [];
    const runs = paragraph.place(line, { x: 0, y: 20, color: black, decorations });
    return { line, runs, decorations };
  });
}
const first = (...args: Parameters<typeof set>) =>
  set(...args)[0] as ReturnType<typeof set>[number];
const widthOf = (text: string) => createParagraph(text, { fonts, size: 10 }).maxWidth;

describe('underline and strike', () => {
  test('draws an underline below the baseline, as long as its text', () => {
    const [stroke, ...rest] = first([['total', under]]).decorations;
    expect(rest).toEqual([]);
    expect(stroke?.x).toBe(0);
    expect(stroke?.length).toBeCloseTo(widthOf('total'), 1);
    expect(stroke?.y).toBeGreaterThan(20);
    expect(stroke?.stroke.width).toBeGreaterThan(0);
    expect(stroke?.stroke.paint).toEqual(black);
  });

  test('draws a strike above the baseline, and both together', () => {
    const [strike] = first([['total', { strike: true }]]).decorations;
    expect(strike?.y).toBeLessThan(20);
    const both = first([['total', { underline: true, strike: true }]]).decorations;
    expect(both).toHaveLength(2);
  });

  test('draws nothing for text without them', () => {
    expect(first([['total']]).decorations).toEqual([]);
  });

  test('covers only its own part, spaces inside it included', () => {
    const [stroke] = first([['an '], ['old rate', under], [' now']]).decorations;
    expect(stroke?.x).toBeCloseTo(widthOf('an x') - widthOf('x'), 1);
    expect(stroke?.length).toBeCloseTo(widthOf('old rate'), 1);
  });

  test('is one stroke over parts that differ only in language or fallback font', () => {
    const parts: Part[] = [
      ['ab', under],
      ['cd', { ...under, lang: 'fr' }],
      [' नमस्ते', under],
    ];
    expect(first(parts).decorations).toHaveLength(1);
  });

  test('takes the colour of its text, changing where the text does', () => {
    const strokes = first([
      ['ab', under],
      ['cd', { ...under, color: red }],
    ]).decorations;
    expect(strokes.map((s) => s.stroke.paint)).toEqual([black, red]);
    expect(strokes[1]?.x).toBeCloseTo((strokes[0]?.length ?? 0) + (strokes[0]?.x ?? 0), 4);
  });

  test('is thicker and lower for larger text', () => {
    const [small, large] = first([
      ['ab', under],
      ['cd', { ...under, size: 20 }],
    ]).decorations;
    expect(large?.stroke.width).toBeCloseTo(2 * (small?.stroke.width ?? 0), 4);
    expect(large?.y).toBeGreaterThan(small?.y ?? 0);
  });

  test('is drawn on each line, without the space the line ends at', () => {
    const lines = set([['seven beta', under]], widthOf('seven ') + 1);
    expect(lines).toHaveLength(2);
    expect(lines[0]?.decorations[0]?.length).toBeCloseTo(widthOf('seven'), 1);
    expect(lines[1]?.decorations[0]?.length).toBeCloseTo(widthOf('beta'), 1);
  });

  test('stretches over widened spaces', () => {
    const lines = set([['aa bb cc', under]], widthOf('aa bb') + 8, 'ltr', true);
    expect(lines[0]?.decorations).toHaveLength(1);
    expect(lines[0]?.decorations[0]?.length).toBeCloseTo(widthOf('aa bb') + 8, 3);
  });

  test('follows right-to-left text', () => {
    const { decorations, line } = first([['مرحبا '], ['تك', under]], 1000, 'rtl');
    expect(decorations).toHaveLength(1);
    // The later word is on the left.
    expect(decorations[0]?.x).toBe(0);
    expect(decorations[0]?.length).toBeLessThan(line.width);
  });

  test('leaves the glyphs where they were', () => {
    const places = (parts: Part[]) => first(parts).runs.flatMap((run) => [...run.x]);
    expect(places([['AV'], ['AV', under]])).toEqual(places([['AVAV']]));
  });

  test('covers a hyphen the line ends with', () => {
    const lines = set([['extra\u00adordinal', under]], widthOf('extra-') + 1);
    const [{ decorations, line }] = lines as [ReturnType<typeof set>[number]];
    expect(decorations).toHaveLength(1);
    expect(decorations[0]?.length).toBeCloseTo(line.width, 3);
  });

  test('stops at a tab', () => {
    const paragraph = createParagraph('a\tb', {
      fonts,
      size: 10,
      tabs: { stops: [{ position: 100, kind: 'left' }], origin: 0 },
      spans: [{ end: 3, fonts, size: 10, underline: true }],
    });
    const decorations: LeaderLine[] = [];
    const [line] = paragraph.spans(1000);
    paragraph.place(line as NonNullable<typeof line>, { x: 0, y: 0, color: black, decorations });
    expect(decorations.map((s) => s.x)).toEqual([0, 100]);
  });
});

describe('underlines around ink', () => {
  const underlines = (text: string, change: Partial<ParagraphSpan> = under) =>
    first([[text, change]]).decorations;
  const gaps = (strokes: LeaderLine[]) =>
    strokes.slice(1).map((next, i) => {
      const before = strokes[i] as LeaderLine;
      return [before.x + before.length, next.x] as const;
    });

  test('are broken around a descender, with room on both sides', () => {
    const strokes = underlines('apa');
    expect(strokes).toHaveLength(2);
    const [[from, to] = [0, 0]] = gaps(strokes);
    const { width } = (strokes[0] as LeaderLine).stroke;
    // The stem of the p, and the room beside it: much less than the letter.
    expect(from).toBeGreaterThan(widthOf('a') - width);
    expect(to).toBeLessThan(widthOf('ap'));
    expect(to - from).toBeGreaterThan(2 * width);
    expect(to - from).toBeLessThan(widthOf('p'));
  });

  test('are broken around the dot below an Arabic letter', () => {
    const [{ decorations, line }] = set([['ب', under]], 1000, 'rtl') as [
      ReturnType<typeof set>[number],
    ];
    const covered = decorations.reduce((sum, stroke) => sum + stroke.length, 0);
    expect(decorations.length).toBeGreaterThan(0);
    expect(covered).toBeLessThan(line.width);
  });

  test('are broken by ink of the text beside them', () => {
    const { runs } = first([['p']]);
    // A stroke that ends just before the stem of a p it does not belong to.
    const [stem] = gaps(underlines('p'));
    const [dip] = underlines('p');
    const until = stem?.[0] ?? (dip?.x ?? 0) + (dip?.length ?? 0);
    const stroke = {
      x: -10,
      y: dip?.y ?? 0,
      length: 10 + until + 0.25,
      stroke: (dip as LeaderLine).stroke,
    };
    const [cut] = skipInk([stroke], runs, new Map(fonts.map((font) => [font.id, font])));
    expect(cut?.length).toBeLessThan(stroke.length);
  });

  test('leave strikes unbroken', () => {
    expect(underlines('apagy', { strike: true })).toHaveLength(1);
  });

  test('never overlap one another or leave their text', () => {
    const text = 'gypsy jq, क़ु پچ';
    const [{ decorations, line }] = set([[text, under]]) as [ReturnType<typeof set>[number]];
    let end = 0;
    for (const { x, length, stroke } of decorations) {
      expect(x).toBeGreaterThanOrEqual(end);
      expect(length).toBeGreaterThanOrEqual(stroke.width);
      end = x + length;
    }
    expect(end).toBeLessThanOrEqual(line.width + 1e-3);
  });
});

describe('underline and strike in a ligature', () => {
  const glyphCount = (runs: ReturnType<typeof first>['runs']) =>
    runs.reduce((sum, run) => sum + run.glyphs.length, 0);

  test('split it where a mark starts or ends inside it', () => {
    expect(glyphCount(first([['fi']]).runs)).toBe(1);
    for (const parts of [
      [['f'], ['i', under]],
      [['f', under], ['i']],
    ] as Part[][]) {
      const { runs, decorations } = first(parts);
      expect(glyphCount(runs)).toBe(2);
      expect(decorations).toHaveLength(1);
    }
    const struck = first([['of'], ['fice', { strike: true }]]);
    expect(struck.decorations).toHaveLength(1);
    expect(struck.decorations[0]?.x).toBeCloseTo(widthOf('of'), 1);
  });

  test('keep it where the whole of it is marked', () => {
    expect(glyphCount(first([['fi', under]]).runs)).toBe(1);
  });

  test('keep joined letters of scripts without case', () => {
    const parts: Part[] = [['ل'], ['ا', under]];
    expect(glyphCount(first(parts).runs)).toBe(glyphCount(first([['لا']]).runs));
  });
});

describe('long lines', () => {
  test('place thousands of strokes without searching them all each time', () => {
    const parts = Array.from(
      { length: 8000 },
      (_, i): Part => ['p', { ...under, color: i % 2 ? red : black }],
    );
    const started = performance.now();
    const { decorations } = first(parts, 1e9);
    expect(decorations.length).toBeGreaterThanOrEqual(8000);
    // Searching every glyph for every stroke took many seconds.
    expect(performance.now() - started).toBeLessThan(3000);
  });
});

describe('stroke numbers of a font', () => {
  /** Noto Sans with other numbers for its underline in the `post` table. */
  async function patched(position: number, thickness: number) {
    const data = await Bun.file(join(assets, 'NotoSans-Regular.ttf')).bytes();
    const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
    for (let i = 0; i < view.getUint16(4); i++) {
      const record = 12 + i * 16;
      if (view.getUint32(record) !== 0x706f7374) continue;
      view.setInt16(view.getUint32(record + 8) + 8, position);
      view.setInt16(view.getUint32(record + 8) + 10, thickness);
    }
    return loadFont({ id: 'patched', data }).underline;
  }

  test('are used when text can be drawn with them', async () => {
    expect(await patched(-200, 80)).toEqual({ top: -200, thickness: 80 });
  });

  test('give way to the usual ones when it cannot', async () => {
    for (const [position, thickness] of [
      [-100, 0],
      [-100, -5],
      [-100, 32767],
      [-32768, 50],
    ] as const) {
      expect(await patched(position, thickness)).toEqual({ top: -100, thickness: 50 });
    }
  });
});

describe('stretches of links', () => {
  const link: Partial<ParagraphSpan> = { link: { url: 'https://example.com' } };
  const spans = (parts: Part[], width = 1000, direction: 'ltr' | 'rtl' = 'ltr') => {
    let end = 0;
    const found = parts.map(([text, change]): ParagraphSpan => {
      end += text.length;
      return { end, fonts, size: 10, color: black, ...change };
    });
    const text = parts.map(([part]) => part).join('');
    const paragraph = createParagraph(text, { fonts, size: 10, direction, spans: found });
    return paragraph.spans(width).map((line) => {
      const links: LinkSpan[] = [];
      paragraph.place(line, { x: 0, y: 0, color: black, links });
      return links;
    });
  };

  test('are one over parts that lead to the same place', () => {
    const [links] = spans([['aa ', link], ['bb', { ...link, color: red }], [' cc']]);
    expect(links).toHaveLength(1);
    expect(links?.[0]?.width).toBeCloseTo(widthOf('aa bb'), 1);
  });

  test('part where the place changes', () => {
    const other: Partial<ParagraphSpan> = { link: { url: 'https://example.org' } };
    const [links] = spans([
      ['aa', link],
      ['bb', other],
    ]);
    expect(links).toHaveLength(2);
  });

  test('follow lines, hyphens and right-to-left order', () => {
    const wrapped = spans([['extra\u00adordinal', link]], widthOf('extra-') + 1);
    expect(wrapped.map((links) => links.length)).toEqual([1, 1]);
    expect(wrapped[0]?.[0]?.width).toBeCloseTo(widthOf('extra-'), 1);
    const [rtl] = spans([['مرحبا '], ['تك', link]], 1000, 'rtl');
    expect(rtl?.[0]?.x).toBe(0);
  });

  test('cover a letter of a ligature only where it is linked', () => {
    const [links] = spans([['f'], ['i', link]]);
    expect(links?.[0]?.x).toBeGreaterThan(0);
  });
});
