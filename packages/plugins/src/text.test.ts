import { describe, expect, test } from 'bun:test';
import { build } from '@pageloom/core';
import { render, runsOf } from './testing';

const { paragraph, heading, field, text } = build;

describe('paragraph and heading', () => {
  test('set mixed scripts and data, wrapped to the width', async () => {
    const mixed = paragraph([text('Hello नमस्ते مرحبا '), field('name')], { id: 'p' });
    const result = await render([mixed], { name: 'a long enough name to wrap onto another line' });
    const box = result.pages[0]?.content[0]?.box;
    expect(box?.lines?.length).toBeGreaterThan(1);
    expect(box?.width).toBe(200);
    expect(new Set(runsOf(result).map((run) => run.script))).toEqual(
      new Set(['Latn', 'Deva', 'Arab']),
    );
    for (const run of runsOf(result)) {
      for (const x of run.x) expect(x).toBeLessThanOrEqual(210);
    }
  });

  test('tag headings by level', async () => {
    const result = await render([heading(2, 'Title', { id: 'h' }), paragraph('Body', { id: 'p' })]);
    const roles = result.displayLists[0]?.commands.flatMap((c) =>
      c.op === 'beginTag' ? [c.role] : [],
    );
    expect(roles).toEqual(['H2', 'P']);
  });

  test('start a new line at a break, in the same paragraph', async () => {
    const lines = async (runs: Parameters<typeof paragraph>[0], settings: object = {}) => {
      const result = await render([paragraph(runs, { id: 'p', paragraph: settings })]);
      return result.pages[0]?.content[0]?.box.lines ?? [];
    };
    const broken = await lines([text('one'), { r: 'break' }, { r: 'break' }, text('two')]);
    expect(broken.map((line) => line.runs.map((run) => run.text).join(''))).toEqual([
      'one',
      '',
      'two',
    ]);
    expect(broken.map((line) => line.y)).toEqual(
      [0, 1, 2].map((i) => i * (broken[0]?.height ?? 0)),
    );

    // Right-to-left text stays on the right after the break, even where a line starts in Latin.
    const mixed = await lines([text('مرحبا'), { r: 'break' }, text('abc')], { direction: 'auto' });
    expect(mixed).toHaveLength(2);
    for (const line of mixed) {
      const right = Math.max(...line.runs.flatMap((run) => [...run.x]));
      expect(right).toBeGreaterThan(150);
    }
  });

  test('divide words, or keep them whole, by their marks', async () => {
    const word = 'internationalisation';
    // Too long a line for the box, so the last word moves down whole or is divided.
    const lines = async (hyphenate: boolean, marks?: boolean) => {
      const run = text(word, { lang: 'en', ...(marks !== undefined && { hyphenate: marks }) });
      const runs = [text('We looked at the long word ', { lang: 'en' }), run];
      const result = await render([paragraph(runs, { id: 'p', paragraph: { hyphenate } })]);
      const found = result.pages[0]?.content[0]?.box.lines ?? [];
      return found.map((line) => line.runs.map((part) => part.text).join(''));
    };
    const whole = (found: string[]) => found.some((line) => line.includes(word));
    expect(whole(await lines(true, false))).toBe(true);
    expect(whole(await lines(false, true))).toBe(false);
    // Without the mark a word does as its paragraph says.
    expect(whole(await lines(false))).toBe(true);
    expect(whole(await lines(true))).toBe(false);
  });

  test('make marked text a link, in each stretch it is set in', async () => {
    const link = 'https://example.com/a b';
    const runs = [
      text('See '),
      text('the long page that tells you all about every part of it', { link }),
      text(' now.'),
    ];
    const plain = [
      text('See '),
      text('the long page that tells you all about every part of it'),
      text(' now.'),
    ];
    const lay = async (content: typeof runs) =>
      render([paragraph(content, { id: 'p' })]).then((result) => ({
        runs: runsOf(result),
        lines: result.pages[0]?.content[0]?.box.lines ?? [],
        links: result.displayLists[0]?.commands.flatMap((c) => (c.op === 'link' ? [c] : [])) ?? [],
      }));
    const found = await lay(runs);
    expect(found.lines.length).toBeGreaterThan(1);
    expect(found.links.length).toBe(found.lines.length);
    for (const { target, rect } of found.links) {
      expect(target).toEqual({ url: 'https://example.com/a%20b' });
      expect(rect.width).toBeGreaterThan(0);
      expect(rect.x + rect.width).toBeLessThanOrEqual(210.001);
    }
    // Every stretch says the whole link's visible text (adr/0233).
    for (const { text: said } of found.links) {
      expect(said).toBe('the long page that tells you all about every part of it');
    }
    // A link changes nothing that is seen.
    const places = (all: typeof found.runs) =>
      all.flatMap((run) => [...run.x].map((x, i) => [x, run.y[i]]));
    expect(places(found.runs)).toEqual(places((await lay(plain)).runs));
  });

  test('a link says the text of its parts with other marks (adr/0233)', async () => {
    const link = 'https://example.com/';
    const result = await render([
      paragraph([text('Read '), text('the', { link }), text(' guide', { link, bold: true })], {
        id: 'p',
      }),
    ]);
    const said = result.displayLists[0]?.commands.flatMap((c) => (c.op === 'link' ? [c.text] : []));
    expect(said?.length).toBeGreaterThan(0);
    for (const text of said ?? []) expect(text).toBe('the guide');
  });

  test('refuse links they cannot write', async () => {
    const linked = (link: string) => render([paragraph([text('a', { link })], { id: 'p' })]);
    // The builder's linter stops other schemes; this one passes it.
    await expect(linked('https://a\u0000')).rejects.toThrow('render.link');
  });

  test('link to a block, noting its place on the page it first appears on', async () => {
    const jump = paragraph([text('go', { link: '#end' })], { id: 'start' });
    const filler = Array.from({ length: 8 }, (_, i) => paragraph('filler', { id: `f${i}` }));
    const result = await render([jump, ...filler, paragraph('there', { id: 'end' })], {}, 90);
    expect(result.pages.length).toBeGreaterThan(1);
    const anchors = result.displayLists.flatMap((list, page) =>
      list.commands.flatMap((c) => (c.op === 'anchor' ? [{ page, ...c }] : [])),
    );
    expect(anchors.map((anchor) => anchor.blockId)).toEqual(['end']);
    expect(anchors[0]?.page).toBe(result.pages.length - 1);
    expect(anchors[0]?.x).toBe(10);
  });

  test('note one place for a block that is broken across pages', async () => {
    const jump = paragraph([text('go', { link: '#rows' })], { id: 'start' });
    const rows = build.block({
      t: 'table',
      id: 'rows',
      binding: 'items',
      columns: [build.column('Item', { path: 'name' })],
    });
    const items = Array.from({ length: 30 }, (_, i) => ({ name: `Item ${i}` }));
    const result = await render([jump, rows], { items }, 120);
    expect(result.pages.length).toBeGreaterThan(1);
    const anchors = result.displayLists.map(
      (list) => list.commands.filter((c) => c.op === 'anchor').length,
    );
    expect(anchors).toEqual([1, ...result.pages.slice(1).map(() => 0)]);
  });

  test('refuse a link to a block that the body does not show', async () => {
    const jump = paragraph([text('go', { link: '#top' })], { id: 'start' });
    const header = { default: [paragraph('Running', { id: 'top' })] };
    await expect(render([jump], {}, 600, { header })).rejects.toThrow('(start)');
  });

  test('name the block that holds an address they cannot write', async () => {
    const bad = paragraph([text('a', { link: 'https://a\\b' })], { id: 'holder' });
    await expect(render([paragraph('x', { id: 'x' }), bad])).rejects.toThrow('(holder)');
    const header = { default: [bad] };
    await expect(render([paragraph('x', { id: 'x' })], {}, 600, { header })).rejects.toThrow(
      '(holder)',
    );
  });

  test('keep the links of headers and footers on every page', async () => {
    const link = 'https://example.com';
    const running = (id: string) => ({ default: [paragraph([text('go', { link })], { id })] });
    const body = Array.from({ length: 30 }, (_, i) => paragraph('line', { id: `l${i}` }));
    const settings = { header: running('head'), footer: running('foot') };
    const result = await render(body, {}, 300, settings);
    expect(result.pages.length).toBeGreaterThan(1);
    for (const list of result.displayLists) {
      const found = list.commands.flatMap((c) => (c.op === 'link' ? [c] : []));
      const [above, below] = found;
      expect(found).toHaveLength(2);
      expect(above?.rect.y).toBeLessThan(below?.rect.y as number);
    }
  });

  test('part a link at a tab, which is not clickable', async () => {
    const run = text('ab\tcd', { link: 'https://example.com' });
    const tabbed = paragraph([run], {
      id: 'p',
      paragraph: { tabStops: [{ position: 100, kind: 'left' }] },
    });
    const result = await render([tabbed]);
    const found = result.displayLists[0]?.commands.flatMap((c) => (c.op === 'link' ? [c] : []));
    expect(found).toHaveLength(2);
    expect(found?.[1]?.rect.x).toBeCloseTo(110, 4);
    expect((found?.[0]?.rect.x ?? 0) + (found?.[0]?.rect.width ?? 0)).toBeLessThan(110);
  });

  test('show computed values and formats in fields', async () => {
    const money = { type: 'currency', currency: 'EUR' } as const;
    const runs = [field('total', { format: money }), text(' for '), field('count')];
    const computed = { total: 'sum(items, qty * price)', count: 'count(items)' };
    const data = {
      items: [
        { qty: 3, price: 0.1 },
        { qty: 1, price: 0.2 },
      ],
      total: 999,
    };
    const result = await render([paragraph(runs, { id: 'p' })], data, 600, {}, computed);
    expect(
      runsOf(result)
        .map((run) => run.text)
        .join(''),
    ).toBe('€0.50 for 2');
  });

  test('say where a computed value fails', async () => {
    const shown = paragraph([field('total')], { id: 'p' });
    const failing = (computed: Record<string, string>) =>
      render([shown], { n: 0 }, 600, {}, computed);
    await expect(failing({ total: '1 / n' })).rejects.toThrow('expr.divide_by_zero');
    await expect(failing({ total: 'missing + 1' })).rejects.toThrow('(missing)');
  });

  const when = (id: string, condition: string, children: object[], otherwise: object[] = []) =>
    ({ id, t: 'if', when: condition, children, else: otherwise }) as never;
  const shown = async (...args: Parameters<typeof render>) => {
    const result = await render(...args);
    return runsOf(result).map((run) => run.text);
  };

  test('show the blocks of a condition that holds, and the others if it does not', async () => {
    const body = [
      paragraph('a', { id: 'a' }),
      when('c', 'total > 100', [paragraph('big', { id: 'b' })], [paragraph('small', { id: 's' })]),
      when('n', 'note', [paragraph('note', { id: 'o' })]),
      paragraph('z', { id: 'z' }),
    ];
    expect(await shown(body, { total: 500, note: null })).toEqual(['a', 'big', 'z']);
    expect(await shown(body, { total: 5, note: true })).toEqual(['a', 'small', 'note', 'z']);
  });

  test('nest conditions, which may use computed values', async () => {
    const inner = when('i', 'half > 10', [paragraph('both', { id: 'b' })]);
    const body = [when('o', 'total > 0', [inner, paragraph('one', { id: 'p' })])];
    const computed = { half: 'total / 2' };
    expect(await shown(body, { total: 30 }, 600, {}, computed)).toEqual(['both', 'one']);
    expect(await shown(body, { total: 10 }, 600, {}, computed)).toEqual(['one']);
    expect(await shown(body, { total: 0 }, 600, {}, computed)).toEqual([]);
  });

  test('decide conditions in headers and footers too', async () => {
    const header = { default: [when('h', 'draft', [paragraph('DRAFT', { id: 'd' })])] };
    const body = [paragraph('text', { id: 't' })];
    expect(await shown(body, { draft: true }, 600, { header })).toContain('DRAFT');
    expect(await shown(body, { draft: false }, 600, { header })).toEqual(['text']);
  });

  test('read nothing for a branch that is not shown', async () => {
    const hidden = [paragraph([field('absent')], { id: 'f' })];
    expect(await shown([when('c', 'false', hidden)])).toEqual([]);
  });

  test('refuse a condition they cannot decide, and settings that would be lost', async () => {
    const one = [paragraph('x', { id: 'x' })];
    await expect(shown([when('c', 'total', one)], { total: 1 })).rejects.toThrow('expr.type');
    await expect(shown([when('c', 'missing', one)])).rejects.toThrow('data.required');
    const styled = { id: 'c', t: 'if', when: 'true', children: one, breakBefore: 'page' } as never;
    await expect(shown([styled])).rejects.toThrow('c.breakBefore');
  });

  test('refuse an unknown type of block wherever it stands', async () => {
    const hidden = [{ id: 'q', t: 'address', binding: 'x', lines: 'auto' }];
    await expect(shown([when('c', 'false', hidden)])).rejects.toThrow('template.block_type');
  });

  test('refuse a link to a block that a condition hides', async () => {
    const body = [
      paragraph([text('go', { link: '#there' })], { id: 'a' }),
      when('c', 'false', [paragraph('there', { id: 'there' })]),
    ];
    await expect(shown(body)).rejects.toThrow('render.link');
  });

  test('apply paragraph settings and marks', async () => {
    const end = paragraph([text('end', { size: 20 })], {
      id: 'p',
      paragraph: { align: 'end' },
    });
    const [run] = runsOf(await render([end]));
    expect(run?.size).toBe(20);
    expect(run?.x[0]).toBeGreaterThan(150);
  });

  test('move a paragraph that does not fit to the next page', async () => {
    const body = ['a', 'b', 'c'].map((id) => paragraph(`${id} `.repeat(120), { id }));
    const result = await render(body, {}, 100);
    expect(result.pages.map((page) => page.content.map((f) => f.box.id))).toEqual([
      ['a'],
      ['b'],
      ['c'],
    ]);
  });

  test('lay out a paragraph without text', async () => {
    const result = await render([build.block({ t: 'paragraph', id: 'p', runs: [] })]);
    expect(result.pages[0]?.content[0]?.box.height).toBe(0);
  });

  test('reject a level on a paragraph and a word wider than the page', async () => {
    const level = build.block({ t: 'paragraph', id: 'p', runs: [], level: 2 });
    await expect(render([level])).rejects.toThrow('p.level');
    await expect(render([paragraph('a'.repeat(80), { id: 'p' })])).rejects.toThrow('render.text');
  });

  test('space and indent a paragraph', async () => {
    const heights = async (settings: object) => {
      const result = await render([paragraph('a', { id: 'p', paragraph: settings })]);
      return result.pages[0]?.content[0]?.box;
    };
    const plain = await heights({});
    const spaced = await heights({ spaceBefore: 4, spaceAfter: 2, indent: { start: 9 } });
    expect(spaced?.height).toBeCloseTo((plain?.height ?? 0) + 6, 6);
    expect(spaced?.lines?.[0]?.runs[0]?.x[0]).toBeCloseTo(9, 4);
  });

  test('reject what they do not set yet', async () => {
    const lit = paragraph(
      [text('a', { outline: { width: 1, paint: { kind: 'solid', color: '#000000' } } } as never)],
      { id: 'p' },
    );
    await expect(render([lit])).rejects.toThrow('outline');
  });
});
