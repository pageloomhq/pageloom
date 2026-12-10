import { describe, expect, test } from 'bun:test';
import { type Block, build, insertBlock, moveBlock, type Run } from '@pageloom/core';
import { layoutDocument } from '@pageloom/engine';
import { builtinPlugins } from './registry';
import { render, resources, runsOf } from './testing';

const heading = (id: string, text: string, level: 1 | 2 | 3 = 1): Block =>
  build.block({ t: 'heading', id, level, runs: [{ r: 'text', text }] } as never);
const toc = (levels: number[] = [1, 2, 3], id = 'toc'): Block =>
  build.block({ t: 'toc', id, levels } as never);
const filler = (count: number, prefix = 'f') =>
  Array.from({ length: count }, (_, i) => build.paragraph(`${prefix}${i}`));
const says = (id: string, runs: Run[]): Block => build.block({ t: 'paragraph', id, runs } as never);

type Result = Awaited<ReturnType<typeof render>>;
const lines = (result: Result) =>
  result.pages.flatMap((_, page) =>
    runsOf(result, page).map((run) => [page + 1, run.text] as const),
  );
const pageOfText = (result: Result, text: string) =>
  lines(result).findLast(([, t]) => t === text)?.[0];
// The contents lines: the title, then the number right of it.
const entries = (result: Result) => {
  const found = lines(result)
    .filter(([page]) => page === 1)
    .map(([, text]) => text);
  return found;
};

describe('contents', () => {
  test('lists the headings of its levels, in order, with the page each stands on', async () => {
    const result = await render(
      [
        toc([1, 2]),
        heading('a', 'Alpha'),
        ...filler(10, 'x'),
        heading('b', 'Beta', 2),
        heading('c', 'Gamma', 3),
        ...filler(10, 'y'),
        heading('d', 'Delta'),
      ],
      {},
      100,
    );
    const first = entries(result);
    const at = (title: string) => String(pageOfText(result, title));
    expect(first.slice(0, 6)).toEqual([
      'Alpha',
      at('Alpha'),
      'Beta',
      at('Beta'),
      'Delta',
      at('Delta'),
    ]);
    expect(first).not.toContain('Gamma');
    expect(result.pages.length).toBeGreaterThan(2);
  });

  test('leads to each heading', async () => {
    const result = await render([toc([1]), heading('a', 'Alpha'), heading('b', 'Beta')], {}, 300);
    const links = (result.displayLists[0]?.commands ?? []).filter((c) => c.op === 'link');
    expect(links.length).toBeGreaterThanOrEqual(4);
  });

  test('lists the headings of later sections', async () => {
    const page = {
      size: { width: 220, height: 120 },
      margins: { top: 10, right: 10, bottom: 10, left: 10 },
    };
    const template = build.template(
      [
        build.section([toc([1])], { page }),
        build.section([heading('a', 'Alpha'), ...filler(3, 'p')], { page }),
        build.section([heading('b', 'Beta')], { page }),
      ],
      { fonts: [{ id: 'body', family: 'Noto Sans', source: 'builtin' }] },
    );
    const result = await layoutDocument(template, {}, { plugins: builtinPlugins, resources });
    const shown = runsOf(result, 0).map((run) => run.text);
    expect(shown.slice(0, 4)).toEqual(['Alpha', '2', 'Beta', String(pageOfText(result, 'Beta'))]);
  });

  test('page numbers settle when the contents itself moves the headings', async () => {
    const blocks = [
      toc([1]),
      ...Array.from({ length: 14 }, (_, i) => heading(`h${i}`, `Head ${i}`)),
    ];
    const result = await render(blocks, {}, 100);
    const shown = lines(result).filter(([, t]) => /^Head \d+$/.test(t));
    const listed = shown.filter(([page]) => page === 1);
    for (const [at, [, title]] of listed.entries()) {
      const number = lines(result)
        .filter(([page]) => page === 1)
        .map(([, text]) => text);
      const index = number.indexOf(title as string);
      expect(Number(number[index + 1])).toBe(
        lines(result).findLast(([, text]) => text === title)?.[0] as number,
      );
      expect(at).toBeGreaterThanOrEqual(0);
    }
  });

  test('a contents that finds no heading says so and shows nothing', async () => {
    const result = await render([toc([2]), heading('a', 'Alpha')], {}, 300);
    expect(entries(result)).toEqual(['Alpha']);
    expect(result.warnings.map((w) => w.path)).toContain('toc');
  });

  test('refuses no levels, and a contents inside another block', async () => {
    await expect(render([toc([])], {}, 300)).rejects.toThrow('at least one level');
    const inside = build.block({ t: 'stack', id: 's', children: [toc([1])] } as never);
    await expect(render([inside, heading('a', 'Alpha')], {}, 300)).rejects.toThrow(
      'not inside another block',
    );
  });

  test('a heading that shows fields is listed as it reads', async () => {
    const field = build.block({
      t: 'heading',
      id: 'h',
      level: 1,
      runs: [
        { r: 'text', text: 'For ' },
        { r: 'field', path: 'name' },
      ],
    } as never);
    const result = await render([toc([1]), field], { name: 'Ada' }, 300);
    expect(entries(result).slice(0, 3)).toEqual(['For Ada', '1', 'For Ada']);
  });
});

describe('update after edits', () => {
  const page = {
    size: { width: 220, height: 120 },
    margins: { top: 10, right: 10, bottom: 10, left: 10 },
  };
  const figure = (id: string): Block =>
    build.block({
      t: 'paragraph',
      id,
      runs: [{ r: 'text', text: 'picture' }],
      caption: {
        kind: 'figure',
        position: 'below',
        numbered: true,
        runs: [{ r: 'text', text: 'Device' }],
      },
    } as never);
  const base = build.template(
    [
      build.section(
        [
          toc([1]),
          heading('a', 'Alpha'),
          ...filler(6, 'p'),
          figure('fig'),
          heading('b', 'Beta'),
          says('see', [
            { r: 'text', text: 'See ' },
            { r: 'ref', target: 'fig', show: 'number' },
            { r: 'text', text: ' on page ' },
            { r: 'ref', target: 'b', show: 'page' },
          ]),
        ],
        { page },
      ),
    ],
    { fonts: [{ id: 'body', family: 'Noto Sans', source: 'builtin' }] },
  );
  const draw = (template: typeof base) =>
    layoutDocument(template, {}, { plugins: builtinPlugins, resources });
  const every = (result: Result) => lines(result).map(([, text]) => text);

  test('an inserted heading, an inserted figure and a moved block are all followed', async () => {
    const before = await draw(base);
    expect(every(before)).toContain('Figure 1. Device');
    expect(before.outline.length).toBe(0);

    const edited = insertBlock(
      insertBlock(base, {
        block: heading('n', 'New', 1),
        at: { before: 'a' },
      }),
      { block: figure('fig0'), at: { before: 'a' } },
    );
    const after = await draw(edited);
    const text = every(after);
    // The new figure comes first, so the old one is the second.
    expect(text).toContain('Figure 2. Device');
    expect(text).toContain('Figure 1. Device');
    expect(text.indexOf('New')).toBeGreaterThanOrEqual(0);
    expect(text.slice(0, 6)).toContain('New');
    // The reference reads the new number and the page Beta now stands on.
    const betaPage = pageOfText(after, 'Beta') as number;
    const joined = text.join('');
    expect(joined).toContain(`See Figure 2 on page ${betaPage}`);
    // The contents lists the new heading, and every entry shows the page its heading stands on.
    const entriesOf = runsOf(after, 0).map((run) => run.text);
    expect(entriesOf.slice(0, 6)).toEqual([
      'New',
      String(pageOfText(after, 'New') === 1 ? 1 : pageOfText(after, 'New')),
      'Alpha',
      String(pageOfText(after, 'Alpha')),
      'Beta',
      String(betaPage),
    ]);

    // Moving Beta before Alpha changes the order of the contents.
    const moved = await draw(moveBlock(edited, { id: 'b', to: { before: 'n' } }));
    const first = runsOf(moved, 0).map((run) => run.text);
    expect(first.indexOf('Beta')).toBeLessThan(first.indexOf('Alpha'));
  });
});
