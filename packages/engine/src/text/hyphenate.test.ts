// Automatic hyphenation (adr/0025).
import { describe, expect, test } from 'bun:test';
import { join } from 'node:path';
import fc from 'fast-check';
import de from 'hyphen/patterns/de-1996.js';
import enGb from 'hyphen/patterns/en-gb.js';
import enUs from 'hyphen/patterns/en-us.js';
import es from 'hyphen/patterns/es.js';
import fr from 'hyphen/patterns/fr.js';
import type { ResolvedStyle } from '../contracts/text';
import { resolveStyle } from '../resolve/style';
import { hyphenPoints } from './hyphenate';
import { createParagraph, type ParagraphSpan } from './paragraph';
import { createTextService } from './service';
import { loadFont } from './shape';

const path = join(import.meta.dir, '../../../../assets/fonts/NotoSans-Regular.ttf');
const fonts = [await loadFont({ id: 'latin', data: await Bun.file(path).bytes() })];

const divided = (word: string, lang: string) => {
  let result = '';
  let from = 0;
  for (const at of hyphenPoints(word, () => lang)) {
    result += `${word.slice(from, at)}-`;
    from = at;
  }
  return result + word.slice(from);
};
const set = (text: string, lang = 'en', hyphenate = true) =>
  createParagraph(text, { fonts, size: 10, lang, hyphenate });
const narrowest = (text: string, lang?: string, hyphenate?: boolean) => {
  const paragraph = set(text, lang, hyphenate);
  return paragraph.lines(paragraph.minWidth);
};

describe('hyphenation points', () => {
  test.each([
    ['en', 'hyphenation'],
    ['en-GB', 'hyphenation'],
    ['de', 'Silbentrennung'],
    ['fr', 'typographie'],
    ['es', 'ordenadores'],
  ])('divides a word in %s', (lang, word) => {
    const found = divided(word, lang);
    expect(found).toContain('-');
    expect(found.replaceAll('-', '')).toBe(word);
  });

  test('follows the language', () => {
    expect(divided('hyphenation', 'en-US')).toBe('hy-phen-ation');
  });

  test('keeps two letters before and, in English, three after', () => {
    const words = 'about every ready table above hyphenation typography'.split(' ');
    for (const word of words) {
      for (const at of hyphenPoints(word, () => 'en')) {
        expect(at).toBeGreaterThanOrEqual(2);
        expect(word.length - at).toBeGreaterThanOrEqual(3);
      }
    }
  });

  test.each([
    'hyphenation2',
    'www.hyphenation.example',
    'hyphenation@example',
    'hyphen­ation',
    'hyphénation',
    'hyphen-ation',
  ])('leaves %p as written', (text) => {
    expect(hyphenPoints(text, () => 'en')).toEqual([]);
  });

  test('looks past punctuation and apostrophes', () => {
    const plain = hyphenPoints('typographie', () => 'fr');
    expect(hyphenPoints('(l’typographie),', () => 'fr')).toEqual(plain.map((at) => at + 3));
  });

  test('takes markup as text', () => {
    const plain = hyphenPoints('hyphenation', () => 'en');
    expect(hyphenPoints('<b hyphenation', () => 'en')).toEqual(plain.map((at) => at + 3));
  });

  test.each([undefined, 'it', 'x', ''])('does not divide text in %p', (lang) => {
    expect(hyphenPoints('hyphenation', () => lang)).toEqual([]);
  });

  test('keeps no words in the pattern sets, which all documents share', () => {
    const sizes = () =>
      [enUs, enGb, de, fr, es].map((patterns) => Object.keys(patterns[2] ?? {}).length);
    const before = sizes();
    for (const lang of ['en', 'en-GB', 'de', 'fr', 'es']) hyphenPoints('quarantine', () => lang);
    expect(sizes()).toEqual(before);
  });

  test.each(['\u00a0', '\u2003', '\u202f', '\u3000'])('parts words at the space %p', (space) => {
    const plain = hyphenPoints('typographie', () => 'fr');
    expect(hyphenPoints(`typographie${space}:`, () => 'fr')).toEqual(plain);
    expect(hyphenPoints(`«${space}typographie`, () => 'fr')).toEqual(plain.map((at) => at + 2));
  });

  test('takes a token of any number of parts', () => {
    expect(hyphenPoints(`x${'\u2014'.repeat(1e6)}x`, () => 'en')).toEqual([]);
  });

  test('gives the same points every time', () => {
    const find = () => hyphenPoints('internationalisation hyphenation', () => 'en-GB');
    expect(find()).toEqual(find());
  });
});

describe('hyphenated paragraph', () => {
  test('breaks a long word and shows a hyphen', () => {
    const paragraph = set('hyphenation');
    const lines = paragraph.spans(paragraph.minWidth);
    expect(lines.map((line) => line.text)).toEqual(['hy', 'phen', 'ation']);
    const placed = paragraph.place(lines[0] as (typeof lines)[number], {
      x: 0,
      y: 0,
      color: { kind: 'solid', color: [0, 0, 0] },
    });
    expect(placed.map((run) => run.text)).toEqual(['hy', '­']);
  });

  test('does so only when asked', () => {
    expect(narrowest('hyphenation', 'en', false)).toEqual(['hyphenation']);
    expect(createParagraph('hyphenation', { fonts, size: 10, lang: 'en' }).minWidth).toBe(
      set('hyphenation', 'en', false).minWidth,
    );
  });

  test('is set for each part', () => {
    const spans: ParagraphSpan[] = [
      { end: 12, fonts, size: 10, lang: 'en', hyphenate: false },
      { end: 23, fonts, size: 10, lang: 'en', hyphenate: true },
    ];
    const paragraph = createParagraph('hyphenation hyphenation', { fonts, size: 10, spans });
    expect(paragraph.lines(30)).toEqual(['hyphenation', 'hy', 'phen', 'ation']);
  });

  test('takes the language of each part', () => {
    const spans: ParagraphSpan[] = [
      { end: 12, fonts, size: 10, lang: 'it' },
      { end: 23, fonts, size: 10, lang: 'en' },
    ];
    const paragraph = createParagraph('hyphenation hyphenation', {
      fonts,
      size: 10,
      spans,
      hyphenate: true,
    });
    expect(paragraph.lines(30)).toEqual(['hyphenation', 'hy', 'phen', 'ation']);
  });

  test('divides a ligature between its letters', () => {
    const lines = narrowest('officially', 'en');
    expect(lines.length).toBeGreaterThan(1);
    expect(lines.join('')).toBe('officially');
  });

  test('never makes a line too wide or loses text', () => {
    const word = fc.constantFrom('office', 'hyphenation', 'a', 'typography', 'affluent', 'ready');
    const text = fc.array(word, { minLength: 1, maxLength: 8 }).map((words) => words.join(' '));
    fc.assert(
      fc.property(text, fc.integer({ min: 0, max: 80 }), (text, extra) => {
        const paragraph = set(text);
        const width = paragraph.minWidth + extra;
        const lines = paragraph.spans(width);
        for (const line of lines) {
          expect(line.width).toBeLessThanOrEqual(width + 0.01);
          const placed = paragraph.place(line, {
            x: 0,
            y: 0,
            color: { kind: 'solid', color: [0, 0, 0] },
          });
          expect(placed.every((run) => !run.glyphs.includes(0))).toBe(true);
        }
        const joined = lines.map((line) => line.text).join('');
        expect(joined.replaceAll(' ', '')).toBe(text.replaceAll(' ', ''));
      }),
      { seed: 12, numRuns: 100 },
    );
  });
});

describe('the hyphenate setting', () => {
  const template = { formatVersion: 2 as const, sections: [], fonts: [] };
  const base: ResolvedStyle = {
    font: 'latin',
    weight: 400,
    italic: false,
    size: 10,
    color: { kind: 'solid', color: [0, 0, 0] },
    lineHeight: 1,
    letterSpacing: 0,
    align: 'start',
    direction: 'ltr',
  };
  const service = createTextService(() => fonts);

  test('reaches the lines from a style', () => {
    const lines = (hyphenate: boolean) => {
      const style = resolveStyle(template, { lang: 'en', hyphenate }, base);
      const content = { runs: [{ text: 'hyphenation', style }], style };
      return service.layout(content, service.measure(content).min).lines.length;
    };
    expect(lines(true)).toBe(3);
    expect(lines(false)).toBe(1);
  });
});

describe('the hyphenate setting of a run', () => {
  test('counts over that of its paragraph', () => {
    const style: ResolvedStyle = {
      font: 'latin',
      weight: 400,
      italic: false,
      size: 10,
      color: { kind: 'solid', color: [0, 0, 0] },
      lineHeight: 1,
      letterSpacing: 0,
      align: 'start',
      direction: 'ltr',
      lang: 'en',
    };
    const service = createTextService(() => fonts);
    const lines = (paragraph: boolean, run: boolean) => {
      const runs = [{ text: 'hyphenation', style: { ...style, hyphenate: run } }];
      const content = { runs, style: { ...style, hyphenate: paragraph } };
      return service.layout(content, service.measure(content).min).lines.length;
    };
    expect(lines(true, false)).toBe(1);
    expect(lines(false, true)).toBe(3);
  });
});
