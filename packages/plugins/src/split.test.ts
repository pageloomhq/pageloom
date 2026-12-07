import { describe, expect, test } from 'bun:test';
import { type Block, build } from '@pageloom/core';
import { createTextIndex } from '@pageloom/engine';
import fc from 'fast-check';
import { render } from './testing';

const words = (count: number) => Array.from({ length: count }, (_, i) => `w${i}`).join(' ');
type Laid = Awaited<ReturnType<typeof render>>;

const linesOf = (result: Laid, id: string) =>
  result.pages.map((page) =>
    page.content.filter((found) => found.box.id === id).flatMap((found) => found.box.lines ?? []),
  );

const lineCount = async (count: number) => {
  const tall = await render([build.paragraph(words(count), { id: 'p' }) as Block], {}, 5000);
  return tall.pages[0]?.content[0]?.box.lines?.length ?? 0;
};

/** A paragraph of exactly `lines` lines at the width of the test page. */
async function lined(id: string, lines: number): Promise<Block> {
  let count = lines * 2;
  while ((await lineCount(count)) < lines) count += 1;
  expect(await lineCount(count)).toBe(lines);
  return build.paragraph(words(count), { id }) as Block;
}

/** The height of a line, and so of a page of `n` lines and a little more. */
async function unit() {
  const tall = await render([await lined('p', 4)], {}, 5000);
  const [first, second] = tall.pages[0]?.content[0]?.box.lines ?? [];
  return (second?.y ?? 0) - (first?.y ?? 0);
}
const page = (lineHeight: number, lines: number) => lineHeight * lines + lineHeight / 3;

describe('splitting a paragraph', () => {
  test('divides between lines and loses none', async () => {
    const line = await unit();
    const long = await lined('p', 23);
    const result = await render([long], {}, page(line, 5));
    const parts = linesOf(result, 'p');
    expect(parts.map((part) => part.length)).toEqual([5, 5, 5, 5, 3]);
    // Offsets run on from one page to the next, in one text.
    const all = parts.flat();
    for (const [i, found] of all.entries()) {
      if (i > 0) expect(found.start).toBeGreaterThanOrEqual(all[i - 1]?.end ?? 0);
    }
    // Each part starts at the top of its box and is as tall as its lines.
    for (const found of result.pages.flatMap((p) => p.content)) {
      expect(found.box.lines?.[0]?.y).toBeCloseTo(0, 5);
      const last = found.box.lines?.at(-1);
      expect(found.box.height).toBeGreaterThanOrEqual((last?.y ?? 0) + (last?.height ?? 0) - 0.01);
    }
  });

  test('is how profile 2 differs from profile 1', async () => {
    const line = await unit();
    const body = [await lined('a', 6), await lined('p', 8)];
    await expect(
      render([await lined('p', 23)], {}, page(line, 5), {}, undefined, undefined, undefined, '1'),
    ).rejects.toThrow('taller than a page');
    // Under profile 1 the paragraph that does not fit moves whole; under profile 2 it fills the page.
    const one = await render(body, {}, page(line, 10), {}, undefined, undefined, undefined, '1');
    const two = await render(body, {}, page(line, 10));
    expect(linesOf(one, 'p').map((part) => part.length)).toEqual([0, 8]);
    expect(linesOf(two, 'p').map((part) => part.length)).toEqual([4, 4]);
  });

  test('leaves two lines on each side: a widow is not left, an orphan is not started', async () => {
    const line = await unit();
    const room = page(line, 10);
    // Four lines are left for a five-line paragraph: three stay, so that two go on.
    const widow = await render([await lined('a', 6), await lined('p', 5)], {}, room);
    expect(linesOf(widow, 'p').map((part) => part.length)).toEqual([3, 2]);
    // One line is left: starting there would leave an orphan, so the paragraph moves.
    const orphan = await render([await lined('a', 9), await lined('p', 5)], {}, room);
    expect(linesOf(orphan, 'p').map((part) => part.length)).toEqual([0, 5]);
    expect(orphan.trace.map((found) => found.reason)).toEqual(['orphans']);
    const lone = await render([await lined('a', 6), await lined('p', 5)], {}, page(line, 9));
    expect(lone.trace.map((found) => found.reason)).toEqual(['overflow']);
  });

  test('can be asked for one line, or to stay whole', async () => {
    const line = await unit();
    const room = page(line, 10);
    const loose = { ...(await lined('p', 5)), orphans: 1 } as Block;
    const split = await render([await lined('a', 9), loose], {}, room);
    expect(linesOf(split, 'p').map((part) => part.length)).toEqual([1, 4]);
    const whole = { ...(await lined('p', 5)), keepTogether: true } as Block;
    const kept = await render([await lined('a', 6), whole], {}, room);
    expect(linesOf(kept, 'p').map((part) => part.length)).toEqual([0, 5]);
  });

  test('a heading divides like a paragraph', async () => {
    const line = await unit();
    const text = await lined('h', 7);
    const heading = build.block({
      t: 'heading',
      id: 'h',
      level: 1,
      runs: (text as never as { runs: never }).runs,
    });
    const result = await render([heading as Block], {}, page(line, 4));
    expect(linesOf(result, 'h').map((part) => part.length)).toEqual([4, 3]);
  });

  test('gives positions that a text index finds on whichever page the text falls', async () => {
    const line = await unit();
    const long = await lined('p', 12);
    const result = await render([long], {}, page(line, 4));
    expect(result.pages.length).toBe(3);
    const index = createTextIndex(result.pages);
    const text = (long as never as { runs: { text: string }[] }).runs
      .map((run) => run.text)
      .join('');
    const where = (offset: number) =>
      index.caretRects({ boxId: 'p', offset }).map((rect) => rect.page);
    expect(where(0)).toEqual([0]);
    expect(where(text.length)).toEqual([2]);
    expect(where(Math.floor(text.length / 2))).toEqual([1]);
  });

  test('never loses, repeats or reorders a line, and never makes an empty page', async () => {
    const line = await unit();
    await fc.assert(
      fc.asyncProperty(
        fc.integer({ min: 0, max: 14 }),
        fc.integer({ min: 1, max: 40 }),
        fc.integer({ min: 4, max: 12 }),
        async (before, count, room) => {
          const body = [...(before ? [await lined('a', before)] : []), await lined('p', count)];
          const result = await render(body, {}, page(line, room));
          const parts = linesOf(result, 'p');
          const all = parts.flat();
          expect(all).toHaveLength(count);
          expect(all.map((found) => found.start)).toEqual(
            [...all.map((found) => found.start)].sort((a, b) => a - b),
          );
          for (const found of result.pages) expect(found.content.length).toBeGreaterThan(0);
          // Every part but the first and last has two lines or more.
          for (const part of parts.filter((one) => one.length > 0)) {
            if (count >= 4) expect(part.length).toBeGreaterThanOrEqual(2);
          }
        },
      ),
      { seed: 7, numRuns: 40 },
    );
  }, 60_000);

  test('a heading stays with the paragraph after it, as profile 2 has it', async () => {
    const line = await unit();
    const room = page(line, 10);
    const heading = build.block({
      t: 'heading',
      id: 'h',
      level: 1,
      runs: [{ r: 'text', text: 'Title' }],
    });
    const body = [await lined('a', 8), heading as Block, await lined('p', 6)];
    const two = await render(body, {}, room);
    // Two lines are left, which hold the heading but not the two lines that must go with it.
    expect(two.pages.map((p) => p.content.map((found) => found.box.id))[0]).toEqual(['a']);
    expect(two.trace[0]?.reason).toBe('keep-with-next');
    const one = await render(body, {}, room, {}, undefined, undefined, undefined, '1');
    expect(one.pages.map((p) => p.content.map((found) => found.box.id))[0]).toEqual(['a', 'h']);
    // A heading can be left to stand where it falls.
    const free = [
      await lined('a', 8),
      { ...heading, keepWithNext: false } as Block,
      await lined('p', 6),
    ];
    const loose = await render(free, {}, room);
    expect(loose.pages.map((p) => p.content.map((found) => found.box.id))[0]).toEqual(['a', 'h']);
  });
});
