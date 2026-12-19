import { describe, expect, test } from 'bun:test';
import type { Block, Run, TemplateDocument } from '@pageloom/core';
import fc from 'fast-check';
import { countText, findMatches, modelText, replaceMatches } from './find';
import { headingsOf } from './left-panel';

const template = (blocks: Block[]): TemplateDocument => ({
  formatVersion: 2,
  fonts: [{ id: 'body', family: 'Noto Sans', source: 'builtin' }],
  sections: [
    {
      id: 's',
      page: { size: 'A4', margins: { top: 36, right: 36, bottom: 36, left: 36 } },
      body: blocks,
    },
  ],
});

const para = (id: string, runs: Run[]): Block => ({ id, t: 'paragraph', runs }) as Block;
const words = (id: string, text: string) => para(id, [{ r: 'text', text }]);
const runsOf = (t: TemplateDocument, id: string) =>
  ((t.sections[0] as { body: Block[] }).body.find((b) => b.id === id) as unknown as { runs: Run[] })
    .runs;
const plain = { matchCase: false, wholeWord: false };

describe('findMatches', () => {
  const doc = template([
    words('a', 'The cat sat on the Cathedral mat.'),
    para('b', [
      { r: 'text', text: 'Concat ' },
      { r: 'field', path: 'x' },
      { r: 'text', text: ' CAT' },
    ]),
  ]);

  test('ignores case unless asked', () => {
    expect(findMatches(doc, ['a', 'b'], 'cat', plain)).toEqual([
      { block: 'a', from: 4, to: 7 },
      { block: 'a', from: 19, to: 22 },
      { block: 'b', from: 3, to: 6 },
      { block: 'b', from: 9, to: 12 },
    ]);
    expect(findMatches(doc, ['a', 'b'], 'cat', { ...plain, matchCase: true })).toEqual([
      { block: 'a', from: 4, to: 7 },
      { block: 'b', from: 3, to: 6 },
    ]);
  });

  test('whole words skip matches inside words', () => {
    expect(findMatches(doc, ['a', 'b'], 'cat', { ...plain, wholeWord: true })).toEqual([
      { block: 'a', from: 4, to: 7 },
      { block: 'b', from: 9, to: 12 },
    ]);
  });

  test('whole words find a later match after an inner one', () => {
    const t = template([words('a', 'cats cat')]);
    expect(findMatches(t, ['a'], 'cat', { ...plain, wholeWord: true })).toEqual([
      { block: 'a', from: 5, to: 8 },
    ]);
  });

  test('matches do not overlap', () => {
    const t = template([words('a', 'aaaa')]);
    expect(findMatches(t, ['a'], 'aa', plain).map((m) => m.from)).toEqual([0, 2]);
  });

  test('pattern characters are plain text', () => {
    const t = template([words('a', 'a.b a*b (x) [y]')]);
    expect(findMatches(t, ['a'], '.', plain)).toHaveLength(1);
    expect(findMatches(t, ['a'], '*', plain)).toHaveLength(1);
    expect(findMatches(t, ['a'], '(x)', plain)).toEqual([{ block: 'a', from: 8, to: 11 }]);
  });

  test('offsets stay right where lower case is longer', () => {
    // U+0130 lower-cases to two code units: it stays as it is, so later offsets don't move.
    const t = template([words('a', 'İstanbul cat')]);
    expect(findMatches(t, ['a'], 'CAT', plain)).toEqual([{ block: 'a', from: 9, to: 12 }]);
  });

  test('an empty search finds nothing', () => {
    expect(findMatches(doc, ['a'], '', plain)).toEqual([]);
  });

  test('every match is the query, ignoring case (property)', () => {
    fc.assert(
      fc.property(
        fc.string({ unit: fc.constantFrom('a', 'A', 'b', ' ', '.'), maxLength: 40 }),
        fc.string({ unit: fc.constantFrom('a', 'A', 'b'), minLength: 1, maxLength: 3 }),
        (text, query) => {
          const t = template([words('a', text)]);
          let last = 0;
          for (const match of findMatches(t, ['a'], query, plain)) {
            expect(text.slice(match.from, match.to).toLowerCase()).toBe(query.toLowerCase());
            expect(match.from).toBeGreaterThanOrEqual(last);
            last = match.to;
          }
        },
      ),
    );
  });
});

describe('replaceMatches', () => {
  test('replaces every match and keeps each one’s marks', () => {
    const t = template([
      para('a', [
        { r: 'text', text: 'red ' },
        { r: 'text', text: 'red', marks: { bold: true } },
        { r: 'text', text: ' red' },
      ]),
      words('b', 'Red'),
    ]);
    const matches = findMatches(t, ['a', 'b'], 'red', plain);
    const next = replaceMatches(t, matches, 'blue');
    expect(modelText(runsOf(next, 'a'))).toBe('blue blue blue');
    expect(runsOf(next, 'a').find((r) => r.r === 'text' && r.marks?.bold)).toMatchObject({
      text: 'blue',
    });
    expect(modelText(runsOf(next, 'b'))).toBe('blue');
  });

  test('an empty replacement deletes', () => {
    const t = template([words('a', 'one two one')]);
    const next = replaceMatches(t, findMatches(t, ['a'], 'one', plain), '');
    expect(modelText(runsOf(next, 'a'))).toBe(' two ');
  });

  test('a replacement holding the query does not loop', () => {
    const t = template([words('a', 'ab ab')]);
    const next = replaceMatches(t, findMatches(t, ['a'], 'ab', plain), 'abab');
    expect(modelText(runsOf(next, 'a'))).toBe('abab abab');
  });
});

describe('countText', () => {
  test('counts words, characters and paragraphs', () => {
    expect(countText(['Hello, world!', '', 'Two  words'])).toEqual({
      words: 4,
      characters: 23,
      charactersNoSpaces: 20,
      paragraphs: 2,
    });
  });

  test('a field counts as one word and no characters', () => {
    expect(countText(['Dear \uFFFC,'])).toMatchObject({ words: 2, characters: 6 });
  });

  test('characters are what people see', () => {
    expect(countText(['e\u0301 👍🏽']).characters).toBe(3);
  });
});

describe('headingsOf', () => {
  test('lists body headings in order with their level', () => {
    const t = template([
      { id: 'h1', t: 'heading', level: 1, runs: [{ r: 'text', text: 'Intro' }] } as Block,
      words('p', 'text'),
      { id: 'h2', t: 'heading', level: 2, runs: [] } as unknown as Block,
    ]);
    expect(headingsOf(t)).toEqual([
      { id: 'h1', level: 1, text: 'Intro', section: 's' },
      { id: 'h2', level: 2, text: 'Untitled heading', section: 's' },
    ]);
  });
});
