// CMYK colours in templates stay CMYK in the display list (adr/0130).
import { describe, expect, test } from 'bun:test';
import { type Block, build } from '@pageloom/core';
import { render, runsOf } from './testing';

describe('cmyk() colours', () => {
  test('in a background and in text marks', async () => {
    const text = build.block({
      t: 'paragraph',
      id: 'p',
      runs: [{ r: 'text', text: 'Ink', marks: { color: 'cmyk(1 0 0 0.2)' } }],
    } as never);
    const box = {
      id: 'b',
      t: 'stack',
      children: [text],
      background: { kind: 'solid', color: 'cmyk(0 0.5 1 0)' },
    } as never as Block;
    const result = await render([box]);
    const fills = (result.displayLists[0]?.commands ?? []).flatMap((c) =>
      c.op === 'path' && c.fill?.kind === 'solid' ? [c.fill.color] : [],
    );
    expect(fills).toContainEqual([0, 0.5, 1, 0]);
    const ink = runsOf(result).find((run) => run.text === 'Ink');
    expect(ink?.color).toEqual({ kind: 'solid', color: [1, 0, 0, 0.2] });
  });
});
