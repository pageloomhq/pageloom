import { describe, expect, test } from 'bun:test';
import { type Block, build, type Run } from '@pageloom/core';
import fc from 'fast-check';
import { render, runsOf } from './testing';

const ref = (target: string, show: 'number' | 'title' | 'page'): Run => ({
  r: 'ref',
  target,
  show,
});
const says = (id: string, runs: Run[]): Block => build.block({ t: 'paragraph', id, runs } as never);
const heading = (id: string, text: string): Block =>
  build.block({ t: 'heading', id, level: 1, runs: [{ r: 'text', text }] } as never);
const figure = (id: string, text: string): Block =>
  build.block({
    t: 'paragraph',
    id,
    runs: [{ r: 'text', text: 'picture' }],
    caption: { kind: 'figure', position: 'below', numbered: true, runs: [{ r: 'text', text }] },
  } as never);
const texts = async (blocks: Block[], height = 600) => {
  const result = await render(blocks, {}, height);
  return result.pages.map((_, page) => runsOf(result, page).map((run) => run.text));
};

describe('references', () => {
  test('shows the number of a caption and the text of a heading, before it or after', async () => {
    const [page] = await texts([
      says('a', [
        { r: 'text', text: 'See ' },
        ref('fig', 'number'),
        { r: 'text', text: ' and ' },
        ref('h', 'title'),
      ]),
      heading('h', 'Method'),
      figure('fig', 'The device'),
      says('b', [ref('fig', 'title'), { r: 'text', text: ' is ' }, ref('fig', 'number')]),
    ]);
    expect(page).toEqual([
      'See ',
      'Figure 1',
      ' and ',
      'Method',
      'Method',
      'picture',
      'Figure 1. The device',
      'The device',
      ' is ',
      'Figure 1',
    ]);
  });

  test('shows the page a block stands on, and leads to it', async () => {
    const filler = Array.from({ length: 12 }, (_, i) => build.paragraph(`f${i}`));
    const blocks = [
      says('a', [{ r: 'text', text: 'on page ' }, ref('h', 'page')]),
      ...filler,
      heading('h', 'Later'),
    ];
    const result = await render(blocks, {}, 100);
    const last = result.pages.length;
    expect(last).toBeGreaterThan(1);
    expect(
      runsOf(result, 0)
        .slice(0, 2)
        .map((run) => run.text)
        .join(''),
    ).toBe(`on page ${last}`);
    const links = result.displayLists[0]?.commands.filter((command) => command.op === 'link') ?? [];
    expect(links.length).toBe(1);
  });

  test('refuses a target with no number, and one with no title', async () => {
    await expect(render([says('a', [ref('b', 'number')]), says('b', [])])).rejects.toThrow(
      'no numbered caption',
    );
    await expect(
      render([says('a', [ref('b', 'title')]), build.paragraph('x', { id: 'b' })]),
    ).rejects.toThrow('heading or a captioned');
  });

  test('shows the page each block stands on, whatever comes before it', async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.integer({ min: 0, max: 30 }),
        fc.integer({ min: 60, max: 160 }),
        async (count, height) => {
          const blocks = [
            says('a', [{ r: 'text', text: 'p' }, ref('h', 'page')]),
            ...Array.from({ length: count }, (_, i) => build.paragraph(`f${i}`)),
            heading('h', 'Target'),
          ];
          const result = await render(blocks, {}, height);
          const stands = result.pages.findIndex((_, page) =>
            runsOf(result, page).some((run) => run.text === 'Target'),
          );
          expect(
            runsOf(result, 0)
              .slice(0, 2)
              .map((run) => run.text)
              .join(''),
          ).toBe(`p${stands + 1}`);
        },
      ),
      { numRuns: 25 },
    );
  });
});
