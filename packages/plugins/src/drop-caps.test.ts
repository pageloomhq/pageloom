// Drop caps (adr/0218): the first letter set down several lines, the text beside it.
import { describe, expect, test } from 'bun:test';
import { type Block, build } from '@pageloom/core';
import { render, runsOf } from './testing';

const words =
  'Once upon a time there was a quiet printer that set every line with care and patience, page after page, for years.';
const para = (paragraph: object, text = words) =>
  build.paragraph([build.text(text)], { id: 'p', paragraph } as never) as Block;

describe('drop caps', () => {
  test('sets the first letter large and moves the first lines beside it', async () => {
    const plain = await render([para({})]);
    const dropped = await render([para({ dropCap: { lines: 3 } })]);
    const runs = runsOf(dropped);
    const cap = runs[0];
    expect(cap?.text).toBe('O');
    // Much larger than the text, and drawn below the first line's baseline.
    const bodySize = runsOf(plain)[0]?.size ?? 0;
    expect(cap?.size).toBeGreaterThan(bodySize * 2.5);
    // The rest starts with "nce": the letter is not set twice.
    expect(
      runs
        .slice(1)
        .map((run) => run.text)
        .join(''),
    ).not.toMatch(/^O/);
    expect(runs[1]?.text.startsWith('nce')).toBe(true);
    // The first three lines start beside the letter; the fourth at the margin again.
    const starts = dropped.pages[0]?.content[0]?.box;
    expect(starts).toBeDefined();
    const lineStarts = runs.slice(1).map((run) => run.x[0] ?? 0);
    const margin = Math.min(...runsOf(plain).map((run) => run.x[0] ?? 0));
    expect(lineStarts[0]).toBeGreaterThan(margin + 20);
    expect(Math.min(...lineStarts)).toBeCloseTo(margin, 1);
  });

  test('a short paragraph is as tall as the letter', async () => {
    const short = await render([para({ dropCap: { lines: 3 } }, 'Hi.')]);
    const plain = await render([para({}, 'Hi.')]);
    const height = (doc: Awaited<ReturnType<typeof render>>) =>
      doc.pages[0]?.content[0]?.box.height ?? 0;
    expect(height(short)).toBeGreaterThan(height(plain) * 2.5);
  });

  test('is refused in a list', async () => {
    const item = build.paragraph([build.text('Item')], {
      id: 'li',
      paragraph: { list: { kind: 'bullet', level: 0 }, dropCap: { lines: 2 } },
    } as never) as Block;
    await expect(render([item])).rejects.toThrow('Not in a list.');
  });
});
