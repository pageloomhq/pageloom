import { describe, expect, test } from 'bun:test';
import { type Block, build, type Caption } from '@pageloom/core';
import fc from 'fast-check';
import { render, runsOf } from './testing';

const captioned = (
  id: string,
  text: string,
  caption: Partial<Caption> & { text?: string } = {},
): Block => {
  const { text: words = 'cap', ...rest } = caption;
  return build.block({
    t: 'paragraph',
    id,
    runs: [{ r: 'text', text }],
    caption: {
      kind: 'figure',
      position: 'below',
      numbered: true,
      runs: [{ r: 'text', text: words }],
      ...rest,
    },
  } as never);
};
const texts = async (blocks: Block[], height = 600, ...more: unknown[]) => {
  const result = await (render as (...args: unknown[]) => ReturnType<typeof render>)(
    blocks,
    {},
    height,
    ...more,
  );
  return result.pages.flatMap((_, page) => runsOf(result, page).map((run) => run.text));
};

describe('captions', () => {
  test('sets a numbered caption above or below its block, counting each kind on its own', async () => {
    expect(
      await texts([
        captioned('a', 'one', { text: 'First' }),
        captioned('b', 'two', { kind: 'table', position: 'above', text: 'Sales' }),
        captioned('c', 'three', { text: 'Second' }),
        captioned('d', 'four', { kind: 'equation', text: 'Energy' }),
      ]),
    ).toEqual([
      'one',
      'Figure 1. First',
      'Table 1. Sales',
      'two',
      'three',
      'Figure 2. Second',
      'four',
      'Equation 1. Energy',
    ]);
  });

  test('sets a caption that is not numbered as written', async () => {
    expect(await texts([captioned('a', 'one', { numbered: false, text: 'Plain' })])).toEqual([
      'one',
      'Plain',
    ]);
  });

  test('numbers the copies a repeat makes, and keeps a caption with the block it belongs to', async () => {
    const repeated = build.block({
      t: 'repeat',
      id: 'r',
      binding: 'rows',
      children: [captioned('p', 'item', { position: 'above', text: 'Row' })],
    } as never);
    const result = await render([repeated], { rows: [1, 2, 3] });
    expect(runsOf(result).map((run) => run.text)).toEqual([
      'Figure 1. Row',
      'item',
      'Figure 2. Row',
      'item',
      'Figure 3. Row',
      'item',
    ]);
  });

  test('never leaves a caption above at the foot of a page, or one below alone at the top', async () => {
    const filler = Array.from({ length: 12 }, (_, i) => build.paragraph(`f${i}`));
    for (const position of ['above', 'below'] as const) {
      const pages = await Promise.all(
        [90, 100, 110, 120, 130, 140, 150].map(async (height) => {
          const result = await render(
            [...filler, captioned('x', 'block', { position, text: 'Cap' })],
            {},
            height,
          );
          return result.pages.map((_, page) => runsOf(result, page).map((run) => run.text));
        }),
      );
      for (const set of pages) {
        for (const page of set) {
          if (position === 'above') expect(page.at(-1)).not.toBe('Cap');
          else expect(page[0]).not.toBe('Cap');
        }
      }
    }
  });

  test('uses the style named caption, if the template has one, and works inside a stack', async () => {
    const styled = await render([captioned('a', 'one')], {}, 600, {}, undefined, undefined, {
      caption: { size: 20 },
    });
    const [body, label] = runsOf(styled);
    expect(label?.size).toBe(20);
    expect(body?.size).not.toBe(20);
    const stack = build.block({
      t: 'stack',
      id: 's',
      children: [captioned('b', 'in', { position: 'above' })],
    } as never);
    expect(await texts([stack])).toEqual(['Figure 1. cap', 'in']);
  });

  test('counts as a plain count does', async () => {
    const kinds = ['figure', 'table', 'equation'] as const;
    const labels = { figure: 'Figure', table: 'Table', equation: 'Equation' };
    await fc.assert(
      fc.asyncProperty(
        fc.array(fc.constantFrom(...kinds), { minLength: 1, maxLength: 12 }),
        async (list) => {
          const seen = { figure: 0, table: 0, equation: 0 };
          const expected = list.map((kind) => `${labels[kind]} ${++seen[kind]}. cap`);
          const found = await texts(list.map((kind, i) => captioned(`b${i}`, `t${i}`, { kind })));
          expect(found.filter((text) => text.endsWith('. cap'))).toEqual(expected);
        },
      ),
      { numRuns: 25 },
    );
  });
});
