import { describe, expect, test } from 'bun:test';
import { type Block, build, type Run } from '@pageloom/core';
import { render, runsOf } from './testing';

const note = (text: string): Run => ({ r: 'footnote', runs: [{ r: 'text', text }] });
const says = (id: string, runs: Run[]): Block => build.block({ t: 'paragraph', id, runs } as never);
const words = (n: number) => Array.from({ length: n }, (_, i) => `word${i}`).join(' ');

/** The text runs of each page, and where each stands. */
const pagesOf = async (...args: Parameters<typeof render>) => {
  const result = await render(...args);
  return {
    result,
    texts: result.pages.map((_, page) => runsOf(result, page).map((run) => run.text)),
  };
};

describe('footnotes', () => {
  test('a number in the text, and the note at the foot of the same page', async () => {
    const { result, texts } = await pagesOf([
      says('a', [
        { r: 'text', text: 'Claim' },
        note('Source one.'),
        { r: 'text', text: ' and more' },
      ]),
      says('b', [{ r: 'text', text: 'Second' }, note('Source two.')]),
    ]);
    expect(texts).toEqual([
      ['Claim', '1', ' and more', 'Second', '2', '1', ' Source one.', '2', ' Source two.'],
    ]);
    const runs = runsOf(result, 0);
    const call = runs.find((run) => run.text === '1');
    const body = runs.find((run) => run.text === 'Claim');
    const foot = runs.find((run) => run.text === ' Source one.');
    if (!call || !body || !foot) throw new Error('runs missing');
    // Raised, and smaller; the note stands at the foot.
    expect(call.size).toBeLessThan(body.size);
    expect(call.y[0] as number).toBeLessThan(body.y[0] as number);
    expect(foot.y[0] as number).toBeGreaterThan(500);
    expect(foot.size).toBe(9);
  });

  test('a line moves to the next page with its note when the note would not fit', async () => {
    const filler = Array.from({ length: 6 }, (_, i) =>
      says(`f${i}`, [{ r: 'text', text: words(8) }]),
    );
    const { texts } = await pagesOf(
      [...filler, says('a', [{ r: 'text', text: 'Late' }, note(words(30))])],
      {},
      150,
    );
    const page = texts.findIndex((runs) => runs.includes('Late'));
    expect(page).toBeGreaterThan(0);
    expect((texts[page] as string[]).some((text) => text.startsWith('word0'))).toBe(true);
  });

  test('a long note goes on at the foot of the next page', async () => {
    const { texts } = await pagesOf(
      [
        says('a', [{ r: 'text', text: 'Start' }, note(words(200))]),
        ...Array.from({ length: 4 }, (_, i) => says(`f${i}`, [{ r: 'text', text: words(6) }])),
      ],
      {},
      160,
    );
    expect(texts.length).toBeGreaterThan(1);
    expect(texts[0]).toContain('Start');
    // The text goes on above the rest of the note, which takes at most half of each page.
    expect((texts[1] as string[])[0]).toStartWith('word0 word1');
    expect((texts.at(-1) as string[]).some((text) => text.includes('word199'))).toBe(true);
  });

  test('a long note starts under its call and goes on, under a full-width rule', async () => {
    const filler = Array.from({ length: 3 }, (_, i) =>
      says(`f${i}`, [{ r: 'text', text: words(8) }]),
    );
    const { result, texts } = await pagesOf(
      [...filler, says('a', [{ r: 'text', text: 'Late' }, note(words(120))])],
      {},
      300,
    );
    const page = texts.findIndex((runs) => runs.includes('Late'));
    const here = (texts[page] as string[]).join(' ');
    const next = (texts[page + 1] ?? []).join(' ');
    expect(here).toContain('word0 ');
    expect(next).toContain('word119');
    // The rule above the rest is wider than the one above a page's own notes.
    const ruleWidth = (index: number) =>
      Math.max(
        0,
        ...(result.displayLists[index]?.commands ?? []).flatMap((c) => {
          if (c.op !== 'path' || !c.stroke) return [];
          const xs = c.path.segments.flatMap((s) => (s[0] === 'Z' ? [] : [s[1]]));
          return [Math.max(...xs) - Math.min(...xs)];
        }),
      );
    expect(ruleWidth(page + 1)).toBeGreaterThan(ruleWidth(page) * 2);
  });

  test('numbers restart in each section, or run on, or count by page, in the format asked', async () => {
    const two = (settings: object) =>
      render([says('a', [{ r: 'text', text: 'x' }, note('n1'), note('n2')])], {}, 600, {
        footnotes: settings,
      } as never);
    const calls = async (settings: object) =>
      runsOf(await two(settings), 0)
        .map((run) => run.text)
        .filter((text) => text !== 'x' && !text.startsWith(' n'));
    expect(await calls({ format: '*' })).toEqual(['*', '†', '*', '†']);
    expect(await calls({ format: 'a' })).toEqual(['a', 'b', 'a', 'b']);
    expect(await calls({ numbering: 'page', format: 'i' })).toEqual(['i', 'ii', 'i', 'ii']);
  });

  test('page numbering starts again on each page', async () => {
    const { texts } = await pagesOf(
      [
        says('a', [{ r: 'text', text: 'one' }, note('first')]),
        build.block({ t: 'pageBreak', id: 'br' } as never),
        says('b', [{ r: 'text', text: 'two' }, note('second')]),
      ],
      {},
      200,
      { footnotes: { numbering: 'page' } } as never,
    );
    expect(texts[1]).toEqual(['two', '1', '1', ' second']);
  });

  test('footnotes in a header are refused', async () => {
    expect(() =>
      render([says('a', [{ r: 'text', text: 'x' }])], {}, 600, {
        header: { default: [says('h', [note('no')])] },
      } as never),
    ).toThrow('A footnote stands in the body of a section only');
  });
});
