import { describe, expect, test } from 'bun:test';
import { join } from 'node:path';
import { type Block, build, type TemplateDocument } from '@pageloom/core';
import { encodeDisplayList, type GlyphRun } from '@pageloom/display-list';
import { createMemoryResources } from '../resources/memory';
import { testPlugins } from '../testing/plugins';
import { createFontCache } from '../text/font-cache';
import type { Script } from '../text/script';
import { generatePdf, layoutDocument, type PdfOptions } from './document';
import { RenderError } from './error';

const assets = join(import.meta.dir, '../../../../assets/fonts');
const font = async (id: string, family: string, file: string, scripts: Script[]) => ({
  id,
  family,
  weight: 400,
  style: 'normal' as const,
  scripts,
  data: await Bun.file(join(assets, file)).bytes(),
});
const resources = await createMemoryResources([
  await font('latin', 'Noto Sans', 'NotoSans-Regular.ttf', ['Latn']),
  await font('devanagari', 'Noto Sans Devanagari', 'NotoSansDevanagari-Regular.ttf', ['Deva']),
  await font('arabic', 'Noto Sans Arabic', 'NotoSansArabic-Regular.ttf', ['Arab']),
]);
const options: PdfOptions = {
  resources,
  plugins: testPlugins,
  subsetter: await Bun.file(
    Bun.resolveSync('harfbuzzjs/dist/harfbuzz-subset.wasm', import.meta.dir),
  ).bytes(),
};

const { paragraph, text, field, pageNumber, pageCount, section } = build;

const rows = (count: number) => Array.from({ length: count }, () => [null]);

const BODY: Block[] = [
  paragraph([text('Hello '), field('customer.name')], { id: 'hello' }),
  build.block({ t: 'table', id: 'table', columns: [{}], rows: rows(60) }),
];

function template(
  change: Partial<TemplateDocument['sections'][number]> = {},
  body: Block[] = BODY,
) {
  return build.template(
    [
      section(body, {
        header: { default: [paragraph('Header', { id: 'head' })] },
        footer: {
          default: [
            paragraph([text('Page '), pageNumber(), text(' of '), pageCount()], { id: 'foot' }),
          ],
        },
        ...change,
      }),
    ],
    { fonts: [{ id: 'body', family: 'Noto Sans', source: 'builtin' }] },
  );
}

const data = { customer: { name: 'नमस्ते مرحبا' } };

const textOf = (runs: GlyphRun[]) => runs.map((run) => run.text).join('');

describe('layoutDocument', () => {
  test('fills in data and page numbers and breaks into pages', async () => {
    const result = await layoutDocument(template(), data, options);
    expect(result.pages).toHaveLength(2);
    const runs = result.displayLists.map((list) =>
      list.commands.flatMap((command) => (command.op === 'text' ? [command.run] : [])),
    );
    expect(textOf(runs[0] ?? [])).toBe('HeaderHello नमस्ते مرحباPage 1 of 2');
    expect(textOf(runs[1] ?? [])).toBe('HeaderPage 2 of 2');
    expect(result.displayLists[0]?.resources.fonts).toEqual(['latin', 'devanagari', 'arabic']);
    expect(result.trace.map((d) => [d.page, d.boxId, d.reason])).toEqual([
      [0, 'table', 'overflow'],
    ]);
    // The header at its distance and the footer ending at its distance, both at the left margin.
    const [page] = result.pages;
    expect(page?.header).toMatchObject({ x: 56.69, y: 36 });
    const footer = page?.footer;
    expect((footer?.y ?? 0) + (footer?.height ?? 0)).toBeCloseTo(841.89 - 36, 6);
    const [, header] = runs[0] ?? [];
    expect(header?.x[0]).toBeCloseTo(56.69, 4);
  });

  test('tags content in reading order and marks the rest as artifacts', async () => {
    const [list] = (await layoutDocument(template(), data, options)).displayLists;
    const roles = list?.commands.flatMap((c) => (c.op === 'beginTag' ? [c.role] : []));
    expect(roles).toEqual(['Artifact', 'P', 'Table', 'Artifact']);
    const count = (op: string) => list?.commands.filter((c) => c.op === op).length;
    expect(count('endTag')).toBe(count('beginTag') as number);
  });

  test('counts pages across sections, and within one', async () => {
    const footer = [
      paragraph(
        [pageNumber({ scope: 'section' }), text('/'), pageCount({ scope: 'section' }), pageCount()],
        { id: 'foot2' },
      ),
    ];
    const built = template();
    built.sections.push({
      ...(built.sections[0] as TemplateDocument['sections'][number]),
      id: 'second',
      header: {},
      footer: { default: footer },
      linkToPrevious: false,
      body: [paragraph('End', { id: 'end' })],
      numbering: 'section',
    });
    const result = await layoutDocument(built, data, options);
    expect(result.pages.map((page) => page.index)).toEqual([0, 1, 2]);
    expect(result.pages[2]?.numbering).toEqual({ number: 1, label: '1', scope: 'section' });
    const last = result.displayLists[2]?.commands.flatMap((c) => (c.op === 'text' ? [c.run] : []));
    expect(textOf(last ?? [])).toBe('End1/13');
  });

  test('leaves out the sections whose condition does not hold, and numbers the rest', async () => {
    const built = template();
    const extra = (id: string, when?: string): TemplateDocument['sections'][number] => ({
      ...(built.sections[0] as TemplateDocument['sections'][number]),
      id,
      header: {},
      footer: {},
      linkToPrevious: false,
      body: [paragraph(id, { id: `${id}-p` })],
      ...(when !== undefined && { when }),
    });
    built.sections.push(extra('paid', 'status == "paid"'), extra('unpaid', 'status != "paid"'));
    const wording = async (status: string) => {
      const result = await layoutDocument(built, { ...data, status }, options);
      const lists = result.displayLists.map((list) =>
        textOf(list.commands.flatMap((c) => (c.op === 'text' ? [c.run] : []))),
      );
      return { pages: result.pages.map((page) => page.index), report: result.report, lists };
    };
    const paid = await wording('paid');
    const unpaid = await wording('open');
    expect(paid.lists.at(-1)).toContain('paid');
    expect(paid.lists.at(-1)).not.toContain('unpaid');
    expect(unpaid.lists.at(-1)).toContain('unpaid');
    expect(paid.pages).toEqual(unpaid.pages);
    expect(paid.report.counts.sections).toBe(2);
    // A section left out is still checked.
    built.sections.push({
      ...extra('bad', 'false'),
      page: { size: 'A4', margins: { top: 0, right: 600, bottom: 0, left: 0 } },
    });
    await expect(layoutDocument(built, data, options)).rejects.toThrow('no room');
  });

  test('refuses a document whose every section is left out, and a condition that reads what is missing', async () => {
    const only = template({ when: 'false' });
    await expect(layoutDocument(only, data, options)).rejects.toThrow('render.no_sections');
    const broken = template({ when: 'missing.thing > 1' });
    await expect(layoutDocument(broken, data, options)).rejects.toThrow('data.required');
  });

  test('gives identical display lists and PDF bytes twice', async () => {
    const [first, second] = await Promise.all(
      [1, 2].map(async () => {
        const { displayLists } = await layoutDocument(template(), data, options);
        const pdf = await generatePdf(template(), data, options);
        return { lists: displayLists.map(encodeDisplayList), pdf };
      }),
    );
    expect(first).toEqual(second as NonNullable<typeof second>);
    expect(first?.pdf.length).toBeGreaterThan(1000);
  });

  test('loads the fonts of blocks inside blocks', async () => {
    const inner = paragraph([field('customer.name')], { id: 'inner' });
    const body = [build.stack([build.stack([inner], { id: 'b' })], { id: 'a' })];
    const result = await layoutDocument(template({ header: {}, footer: {} }, body), data, options);
    expect(result.displayLists[0]?.resources.fonts).toEqual(['devanagari', 'arabic']);
    const nested = [build.stack([{ ...inner, breakBefore: 'page' }], { id: 'a' })];
    await expect(layoutDocument(template({}, nested), data, options)).rejects.toThrow(
      'inner.breakBefore',
    );
  });

  test('follows the flow options of a block', async () => {
    const body = [
      paragraph('a', { id: 'a', breakAfter: 'page' }),
      paragraph('b', { id: 'b' }),
      paragraph('c', { id: 'c', breakBefore: 'page' }),
    ];
    const result = await layoutDocument(template({}, body), data, options);
    expect(result.pages).toHaveLength(3);
    expect(result.trace.map((d) => d.reason)).toEqual(['break-after', 'break-before']);
  });

  test('reports what it would otherwise leave out', async () => {
    const cases: [unknown, string][] = [
      [template({}, [paragraph('a', { id: 'a', bookmark: true })]), 'a.bookmark'],
      [template({}, [paragraph('a', { id: 'a', breakBefore: 'column' })]), 'breakBefore'],
      [template({}, [build.block({ t: 'x-acme/thing', id: 'x' })]), 'Third-party'],
    ];
    for (const [input, reason] of cases) {
      await expect(layoutDocument(input, data, options)).rejects.toThrow(reason);
    }
  });

  test('checks the data against the data schema first, listing every problem', async () => {
    const schema = {
      type: 'object' as const,
      required: ['name', 'total'],
      properties: { total: { type: 'number' as const, minimum: 0 } },
    };
    const error = await layoutDocument(
      { ...template(), dataSchema: schema },
      { total: -1 },
      options,
    ).catch((e) => e);
    expect(error).toBeInstanceOf(RenderError);
    expect(error.errors.map((e: { code: string; path: string }) => [e.code, e.path])).toEqual([
      ['data.required', 'name'],
      ['data.range', 'total'],
    ]);
  });

  test('renders the same with a font cache, which later renders use', async () => {
    const cache = createFontCache({ limit: 10_000_000 });
    const handed: unknown[] = [];
    const fontCache = {
      ...cache,
      font: async (file: Parameters<typeof cache.font>[0]) => {
        const font = await cache.font(file);
        handed.push(font.font);
        return font;
      },
    };
    const plain = await generatePdf(template(), data, options);
    for (let i = 0; i < 2; i++) {
      expect(await generatePdf(template(), data, { ...options, fontCache })).toEqual(plain);
    }
    // The second render was given the fonts the first one parsed.
    const half = handed.length / 2;
    expect(half).toBeGreaterThan(0);
    for (const [i, font] of handed.slice(0, half).entries()) expect(handed[half + i]).toBe(font);
    // A cache too small to hold anything changes nothing either.
    const none = createFontCache({ limit: 0 });
    expect(await generatePdf(template(), data, { ...options, fontCache: none })).toEqual(plain);
    expect(none.bytes).toBe(0);
  });

  test('names what is wrong with a code', async () => {
    const code = async (input: unknown, values: object = data) => {
      try {
        await layoutDocument(input, values as never, options);
      } catch (error) {
        return error instanceof RenderError ? error.errors[0]?.code : String(error);
      }
      return 'rendered';
    };
    expect(await code({})).toBe('template.schema');
    expect(await code(template(), {})).toBe('data.required');
    expect(await code(template(), { customer: { name: [] } })).toBe('data.type');
    const withBody = (block: Block) => template({}, [block]);
    expect(await code(withBody(build.block({ t: 'pageBreak', id: 'p' })))).toBe(
      'template.block_type',
    );
    expect(await code(template({ forEach: 'lines' }))).toBe('render.unsupported');
    expect(await code(withBody(paragraph([pageNumber()], { id: 'n' })))).toBe('render.unsupported');
    for (const name of ['a\u0007bell', '漢']) {
      expect(await code(template(), { customer: { name } })).toBe('render.text');
    }
    const unknownFont = template();
    unknownFont.fonts = [{ id: 'body', family: 'Missing', source: 'builtin' }];
    expect(await code(unknownFont)).toBe('resource.font_missing');
  });

  test('shows the last variant on the last page only, and nothing where a variant is null', async () => {
    const footer = (id: string, words: string) => [paragraph(words, { id })];
    const built = template({
      header: { default: [paragraph('Header', { id: 'head' })], last: null },
      footer: {
        default: footer('foot', 'More follows'),
        last: footer('last', 'Total, terms and signature'),
      },
    });
    const result = await layoutDocument(built, data, options);
    const words = result.displayLists.map((list) =>
      textOf(list.commands.flatMap((c) => (c.op === 'text' ? [c.run] : []))),
    );
    expect(words).toHaveLength(2);
    expect(words[0]).toStartWith('Header');
    expect(words[0]).toEndWith('More follows');
    expect(words[1]).toBe('Total, terms and signature');
    expect(result.pages[1]?.header).toBeUndefined();
  });

  test('every mix of first, even and last variants on 1, 2, 3 and 10 pages', async () => {
    const kinds = ['first', 'even', 'last'] as const;
    for (const pages of [1, 2, 3, 10]) {
      const body: Block[] = Array.from({ length: pages }, (_, i) =>
        paragraph('Body', { id: `p${i}`, ...(i > 0 && { breakBefore: 'page' as const }) }),
      );
      for (let mask = 0; mask < 8; mask++) {
        const used = kinds.filter((_, bit) => mask & (1 << bit));
        const variant = (area: string, kind: string) => [
          paragraph(`${area}-${kind}`, { id: `${area}-${kind}` }),
        ];
        const set = (area: string) => ({
          default: variant(area, 'default'),
          ...Object.fromEntries(used.map((kind) => [kind, variant(area, kind)])),
        });
        const built = template({ header: set('H'), footer: set('F') }, body);
        const result = await layoutDocument(built, data, options);
        const words = result.displayLists.map((list) =>
          textOf(list.commands.flatMap((c) => (c.op === 'text' ? [c.run] : []))),
        );
        const expected = words.map((_, i) => {
          if (used.includes('last') && i === pages - 1) return 'last';
          if (used.includes('first') && i === 0) return 'first';
          if (used.includes('even') && (i + 1) % 2 === 0) return 'even';
          return 'default';
        });
        expect(words).toHaveLength(pages);
        expect(words).toEqual(expected.map((kind) => `H-${kind}BodyF-${kind}`));
      }
    }
  });

  test('a linked section takes the header and footer variants it does not set', async () => {
    const built = template();
    const base = built.sections[0] as TemplateDocument['sections'][number];
    const next = (id: string, change: Partial<typeof base> = {}): typeof base => {
      const { header: _, footer: __, ...rest } = base;
      return { ...rest, id, body: [paragraph(id, { id: `${id}-p` })], ...change };
    };
    built.sections.push(
      // Its own footer, the header of the first section.
      next('own-footer', { footer: { default: [paragraph('Own footer', { id: 'own' })] } }),
      // Hidden, but still passes on a header of nothing.
      next('hidden', { header: { first: null }, when: 'false' }),
      next('after-hidden'),
      next('unlinked', { linkToPrevious: false }),
      next('linked-to-unlinked'),
    );
    const result = await layoutDocument(built, data, options);
    const words = result.displayLists.map((list) =>
      textOf(list.commands.flatMap((c) => (c.op === 'text' ? [c.run] : []))),
    );
    expect(words.slice(2)).toEqual([
      'Headerown-footerOwn footer',
      'after-hiddenOwn footer',
      'unlinked',
      'linked-to-unlinked',
    ]);
  });

  test('stands underlay and overlay items on the pages they name', async () => {
    const kinds = ['all', 'first', 'rest', 'odd', 'even', 'last'] as const;
    const overlay = kinds.map((pages, i) => ({
      frame: { x: 10, y: 10 + 20 * i, w: 100, h: 20 },
      block: paragraph(pages, { id: `mark-${pages}` }),
      pages,
    }));
    const body = [build.block({ t: 'table', id: 'table', columns: [{}], rows: rows(150) })];
    const built = template(
      {
        header: {},
        footer: {},
        overlay,
        underlay: [
          {
            frame: { x: 10, y: 10, w: 100, h: 20 },
            block: paragraph('under', { id: 'under-first' }),
            pages: 'first',
          },
        ],
      },
      body,
    );
    const result = await layoutDocument(built, data, options);
    expect(result.pages.length).toBeGreaterThanOrEqual(3);
    const marks = result.pages.map((page) => page.overlay.map((box) => box.id.slice(5)));
    const last = result.pages.length - 1;
    expect(marks[0]).toEqual(['all', 'first', 'odd']);
    expect(marks[1]).toEqual(['all', 'rest', 'even', ...(last === 1 ? ['last'] : [])]);
    expect(marks[last]).toContain('last');
    expect(marks.flat().filter((mark) => mark === 'last')).toHaveLength(1);
    expect(result.pages.map((page) => page.underlay.length)).toEqual(
      result.pages.map((_, i) => (i === 0 ? 1 : 0)),
    );
  });

  test('writes page numbers in their style, from the first number a section gives', async () => {
    const footer = [
      paragraph(
        [
          pageNumber({ scope: 'section', format: 'i' }),
          text('/'),
          pageCount({ format: 'A' }),
          text('/'),
          pageNumber({ format: 'a' }),
        ],
        { id: 'foot2' },
      ),
    ];
    const built = template();
    built.sections.push({
      ...(built.sections[0] as TemplateDocument['sections'][number]),
      id: 'second',
      header: {},
      footer: { default: footer },
      linkToPrevious: false,
      body: [paragraph('End', { id: 'end' })],
      numbering: 'section',
      firstNumber: 4,
    });
    const result = await layoutDocument(built, data, options);
    expect(result.pages[2]?.numbering).toEqual({ number: 4, label: '4', scope: 'section' });
    const last = result.displayLists[2]?.commands.flatMap((c) => (c.op === 'text' ? [c.run] : []));
    expect(textOf(last ?? [])).toBe('Endiv/C/c');
  });

  // Room for "Page 1" on one line, but not for the "Page 999" its height is first found with.
  const narrow = {
    size: { width: 58, height: 400 },
    margins: { top: 60, right: 10, bottom: 60, left: 10 },
  };

  test('stands a footer shorter than with the placeholder numbers at the foot', async () => {
    const footer = [paragraph([text('Page '), pageNumber()], { id: 'foot' })];
    const built = template({ page: narrow, header: {}, footer: { default: footer } }, []);
    const [page] = (await layoutDocument(built, data, options)).pages;
    const box = page?.footer;
    expect((box?.y ?? 0) + (box?.height ?? 0)).toBeCloseTo(400 - 36, 6);
  });

  test('breaks the pages again when a footer grows with its numbers', async () => {
    const footer = [
      paragraph([text('Page '), pageNumber({ format: 'i', scope: 'section' })], { id: 'foot' }),
    ];
    const body = Array.from({ length: 30 }, (_, i) => paragraph(`Line ${i}`, { id: `p${i}` }));
    // Room for "Page cmxcix", which the footer is first measured with, on one line, but not for
    // "Page mmmdccclxxxviii".
    const page = {
      size: { width: 130, height: 400 },
      // The footer, not the margin, decides where the body ends.
      margins: { top: 60, right: 10, bottom: 40, left: 10 },
    };
    const heights = async (firstNumber: number) => {
      const built = template(
        {
          page,
          header: {},
          footer: { default: footer },
          numbering: 'section',
          firstNumber,
        },
        body,
      );
      const { pages } = await layoutDocument(built, data, options);
      // The body never reaches into the footer.
      for (const page of pages) {
        const lowest = Math.max(...page.content.map(({ box }) => box.y + box.height));
        expect(lowest).toBeLessThanOrEqual(page.footer?.y ?? 0);
      }
      return {
        // The first page holds fewer lines when the footer is taller.
        lines: pages[0]?.content.length ?? 0,
        footer: Math.max(...pages.map((page) => page.footer?.height ?? 0)),
      };
    };
    const plain = await heights(1);
    const grown = await heights(3888);
    expect(grown.footer).toBeGreaterThan(plain.footer);
    expect(grown.lines).toBeLessThan(plain.lines);
  });
});
