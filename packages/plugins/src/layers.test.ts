import { describe, expect, test } from 'bun:test';
import { type Block, build } from '@pageloom/core';
import { render } from './testing';

const p = (id: string, text: string, layer?: 'print' | 'screen') =>
  ({ ...build.paragraph(text), id, ...(layer && { layer }) }) as Block;

describe('print-only and screen-only blocks (adr/0180)', () => {
  test('wrap their content in a layer, and an inner layer adds none', async () => {
    const inner = build.stack([p('c', 'Inner', 'screen')]);
    const result = await render([
      p('a', 'Always'),
      p('b', 'Printed', 'print'),
      { ...inner, id: 's', layer: 'print' } as Block,
    ]);
    const ops = result.displayLists[0]?.commands.map((c) =>
      c.op === 'beginLayer' ? `begin:${c.layer}` : c.op === 'text' ? c.run.text : c.op,
    );
    const shown = ops?.filter(
      (op) => op.startsWith('begin:') || op === 'endLayer' || /^[A-Z]/.test(op),
    );
    expect(shown).toEqual([
      'Always',
      'begin:print',
      'Printed',
      'endLayer',
      'begin:print',
      'Inner',
      'endLayer',
    ]);
  });
});
