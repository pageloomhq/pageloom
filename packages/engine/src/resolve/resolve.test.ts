import { describe, expect, test } from 'bun:test';
import { build, PAGE_PRESETS, type TemplateDocument } from '@pageloom/core';
import type { ResourceProvider } from '../contracts/resources';
import { renderError } from '../render/error';
import { withFlags } from '../testing/fonts';
import { byPreference, extensionsOf } from '../text/script';
import { readPath, textOf } from './data';
import { loadFonts } from './fonts';
import { pageGeometry } from './page';
import { replaceRuns } from './runs';
import { resolveStyle } from './style';
import { createValues } from './values';

const empty = createValues(undefined, {});

describe('readPath', () => {
  const data = { a: { list: [{ b: 1 }], none: null } };

  test('follows own properties and list items', () => {
    expect(readPath(data, 'a.list.0.b')).toBe(1);
    expect(textOf(readPath(data, 'a.none'), 'a.none')).toBe('');
  });

  test('reads nothing inherited', () => {
    const missing = ['a.b', 'toString', 'a.__proto__', 'a.list.length', 'a.list.00', 'a.none.x'];
    for (const path of missing) expect(() => readPath(data, path)).toThrow('data.required');
  });
});

test('replaces runs inside a block and leaves free JSON alone', () => {
  const block = build.paragraph([build.field('n')], { id: 'p', meta: { r: 'field' } });
  const replaced = replaceRuns(block, { values: createValues(undefined, { n: 5 }) });
  expect(replaced).toMatchObject({ runs: [{ r: 'text', text: '5' }], meta: { r: 'field' } });
  expect(block).toMatchObject({ runs: [{ r: 'field' }] });
  // A column's cell is read for each row by the table, with the row's item.
  const table = build.table([{ cell: [build.field('x')] }], { id: 't' });
  expect(replaceRuns(table, { values: empty })).toMatchObject({
    columns: [{ cell: [{ r: 'field', path: 'x' }] }],
  });
});

test('sets the generation time it is given, and never reads the clock', () => {
  const block = build.paragraph([{ r: 'now', format: 'date', timeZone: 'UTC' }], { id: 'p' });
  const now = new Date('2026-01-05T12:00:00Z');
  expect(replaceRuns(block, { values: empty, now })).toMatchObject({
    runs: [{ r: 'text', text: 'Jan 5, 2026' }],
  });
  expect(() => replaceRuns(block, { values: empty })).toThrow('render.generation_time');
  const invalid = new Date('yesterday');
  expect(() => replaceRuns(block, { values: empty, now: invalid })).toThrow(
    'render.generation_time',
  );
});

test('turns a break into a newline, and rejects a reference where nothing reads them', () => {
  const block = build.paragraph([build.text('a'), { r: 'break' }, build.text('b')], { id: 'p' });
  expect(replaceRuns(block, { values: empty })).toMatchObject({
    runs: [{ text: 'a' }, { r: 'text', text: '\n' }, { text: 'b' }],
  });
  const referred = build.paragraph([{ r: 'ref', target: 'p', show: 'page' }], { id: 'p' });
  expect(() => replaceRuns(referred, { values: empty })).toThrow('References.');
});

test('shows the running title of its level on a page, and none in the body', () => {
  const titled = build.paragraph(
    [
      build.text('['),
      { r: 'runningTitle', level: 2 },
      build.text('|'),
      { r: 'runningTitle', level: 1 },
    ],
    { id: 'p' },
  );
  const numbers = { number: 1, count: 1 };
  const page = {
    numbers: { document: numbers, section: numbers, record: numbers },
    titles: { 1: 'Chapter' },
  };
  expect(replaceRuns(titled, { values: empty, page })).toMatchObject({
    runs: [{ text: '[' }, { text: '' }, { text: '|' }, { text: 'Chapter' }],
  });
  expect(() => replaceRuns(titled, { values: empty })).toThrow('Running titles in the body.');
});

describe('resolveStyle', () => {
  const template = build.template([build.section([], { id: 's' })], {
    fonts: [{ id: 'f', family: 'A', source: 'builtin' }],
    styles: { big: { size: 20, color: '#ff8000', bold: true } },
  });

  test('applies a named style over the defaults', () => {
    expect(resolveStyle(template, 'big')).toMatchObject({
      font: 'f',
      size: 20,
      weight: 700,
      color: { kind: 'solid', color: [1, 128 / 255, 0] },
    });
  });

  test('accepts language tags and nothing else', () => {
    expect(resolveStyle(template, { lang: 'zh-Hant-TW' }).lang).toBe('zh-Hant-TW');
    for (const lang of ['हिन्दी', 'en GB', 'a'.repeat(36)]) {
      expect(() => resolveStyle(template, { lang })).toThrow('template.lang');
    }
  });

  test('reports what it does not draw', () => {
    const outline = { width: 1, paint: { kind: 'solid', color: '#000000' } } as const;
    expect(() => resolveStyle(template, { outline })).toThrow('outline');
    expect(resolveStyle(template, { highlight: '#ffff00' }).highlight).toEqual({
      kind: 'solid',
      color: [1, 1, 0],
    });
    expect(() => resolveStyle(template, 'toString')).toThrow('does not exist');
    expect(() => resolveStyle({ ...template, fonts: [] }, undefined)).toThrow('font');
  });
});

test('turns a page setup into points', () => {
  const section = build.section([], { id: 's', page: { orientation: 'landscape' } });
  expect(pageGeometry(section, 's')).toMatchObject({
    size: { width: 841.89, height: 595.28 },
    headerDistance: 36,
  });
  const wide: TemplateDocument['sections'][number] = build.section([], {
    id: 's',
    page: { margins: { top: 0, right: 300, bottom: 0, left: 300 } },
  });
  expect(() => pageGeometry(wide, 's')).toThrow('no room');
});

describe('page margins', () => {
  const edge = (side: number) => ({ top: side, right: side, bottom: side, left: side });
  const of = (page: object) => pageGeometry(build.section([], { id: 's', page } as never), 's');

  test('a gutter adds to the margin on its edge, on the first page too', () => {
    expect(of({ margins: edge(50), gutter: { size: 20, edge: 'left' } })).toMatchObject({
      margins: { ...edge(50), left: 70 },
    });
    const top = of({
      margins: edge(50),
      firstPageMargins: { top: 100 },
      gutter: { size: 20, edge: 'top' },
    });
    expect(top.margins.top).toBe(70);
    expect(top.firstPageMargins).toEqual({ ...edge(50), top: 120 });
  });

  test('the first page may move its content but not narrow it', () => {
    expect(of({ margins: edge(50), firstPageMargins: { left: 70, right: 30 } })).toMatchObject({
      firstPageMargins: { left: 70, right: 30 },
    });
    expect(() => of({ margins: edge(50), firstPageMargins: { left: 70 } })).toThrow('as wide');
    expect(() => of({ margins: edge(50), firstPageMargins: { top: 800, bottom: 50 } })).toThrow(
      'no room',
    );
  });

  test('mirrored is kept', () => {
    expect(of({ mirrored: true }).mirrored).toBe(true);
    expect(of({}).mirrored).toBe(false);
  });
});

describe('page sizes', () => {
  const zero = { top: 0, right: 0, bottom: 0, left: 0 };
  const of = (size: unknown, orientation?: 'landscape') =>
    pageGeometry(
      build.section([], { id: 's', page: { size, orientation, margins: zero } } as never),
      's',
    ).size;

  test("every preset has a size, in the standards' millimetres", () => {
    for (const preset of PAGE_PRESETS) {
      const { width, height } = of(preset);
      expect(width).toBeGreaterThan(0);
      expect(height).toBeGreaterThanOrEqual(width);
    }
    expect(of('A4')).toEqual({ width: 595.28, height: 841.89 });
    expect(of('A0')).toEqual({ width: 2383.94, height: 3370.39 });
    expect(of('A10')).toEqual({ width: 73.7, height: 104.88 });
    expect(of('B5')).toEqual({ width: 498.9, height: 708.66 });
    expect(of('Letter')).toEqual({ width: 612, height: 792 });
    expect(of('Tabloid', 'landscape')).toEqual({ width: 1224, height: 792 });
    expect(of('Executive')).toEqual({ width: 522, height: 756 });
    expect(of('JIS-B4')).toEqual({ width: 728.5, height: 1031.81 });
  });

  test('a custom size is used as given, up to what a PDF can hold', () => {
    expect(of({ width: 300, height: 400 })).toEqual({ width: 300, height: 400 });
    expect(() => of({ width: 300, height: 20000 })).toThrow('14,400');
  });

  test('a roll is as wide as its paper and as long as what is on it, up to what a PDF holds', () => {
    const roll = (page: object) =>
      pageGeometry(build.section([], { id: 's', page: { margins: zero, ...page } } as never), 's');
    expect(roll({ size: 'Receipt80' })).toMatchObject({
      continuous: true,
      size: { width: 226.77, height: 14400 },
    });
    expect(roll({ size: 'Receipt58' }).size.width).toBe(164.41);
    expect(roll({ size: { width: 200, height: 300 }, continuous: true }).size).toEqual({
      width: 200,
      height: 14400,
    });
    expect(roll({ size: 'A4' }).continuous).toBe(false);
    expect(() => roll({ size: 'Receipt58', orientation: 'landscape' })).toThrow('no orientation');
  });
});

describe('loadFonts', () => {
  const template = build.template([build.section([], { id: 's' })], {
    fonts: [{ id: 'f', family: 'A', source: 'builtin' }],
  });

  const file = async (id: string) => ({
    id,
    data: await Bun.file(`${import.meta.dir}/../../../../assets/fonts/${id}-Regular.ttf`).bytes(),
  });

  /** Loads fonts for the texts from a provider with the given fallback for each script. */
  async function load(texts: string[], fallbacks: Record<string, string> = {}) {
    const asked: string[] = [];
    const provider = {
      font: () => file('NotoSans'),
      fallbackFonts: async (script: string) => {
        asked.push(script);
        const id = fallbacks[script];
        return id ? [await file(id)] : [];
      },
    } as unknown as ResourceProvider;
    const style = resolveStyle(template, undefined);
    const needs = texts.map((text) => ({ text, style }));
    return { asked, fonts: await loadFonts(template, provider, needs) };
  }

  const asked = async (...texts: string[]) => (await load(texts)).asked;

  test('asks for Latin first, then the other scripts by code', async () => {
    expect(await asked('नमस्ते', 'مرحبا 12', 'abc', 'שלום')).toEqual([
      'Latn',
      'Arab',
      'Deva',
      'Hebr',
    ]);
  });

  test('asks for more fonts only for characters that none loaded has', async () => {
    // The primary font has these.
    expect(await asked('1·2 + 3')).toEqual([]);
    // The font of the letters has the danda.
    const hindi = await load(['क।'], { Deva: 'NotoSansDevanagari' });
    expect(hindi.asked).toEqual(['Deva']);
    // Its users, then the fallbacks for symbols and emoji.
    const users = byPreference(extensionsOf(0x965) ?? []);
    expect(await asked('॥')).toEqual([...users, 'Zsym', 'Zsye']);
    // A mark without a script or users of its own.
    expect(await asked('a \u0953')).toEqual(['Latn', 'Deva']);
  });

  test('asks for symbol and emoji fonts for characters without users', async () => {
    // A symbol, then an emoji, that the primary font does not have.
    expect(await asked('\u2190')).toEqual(['Zsym', 'Zsye']);
    expect(await asked('\u{1f600}')).toEqual(['Zsye', 'Zsym']);
  });

  test('puts the style fallback families first and passes the language on', async () => {
    const calls: unknown[] = [];
    const provider = {
      font: async (ref: { id: string; family: string }) => {
        calls.push(ref.family);
        return file(ref.family === 'A' ? 'NotoSans' : 'NotoSansArabic');
      },
      fallbackFonts: async (script: string, _: unknown, lang?: string) => {
        calls.push([script, lang]);
        return script === 'Deva' ? [await file('NotoSansDevanagari')] : [];
      },
    } as unknown as ResourceProvider;
    const style = resolveStyle(template, { fallback: ['Other'], lang: 'hi' });
    const fonts = await loadFonts(template, provider, [{ text: 'कि', style }]);
    expect(calls).toEqual(['A', 'Other', ['Deva', 'hi']]);
    expect(fonts.chain(style).map((font) => [font.id, font.serves])).toEqual([
      ['NotoSans', undefined],
      ['NotoSansArabic', undefined],
      ['NotoSansDevanagari', new Map([['Deva', 0]])],
    ]);
    // Another language is another chain, which must be asked for.
    expect(() => fonts.chain({ ...style, lang: 'ne' })).toThrow('not requested');
  });

  /** A provider with the fallback family "Other" and bold for no font. */
  const partial: ResourceProvider = {
    font: async (ref: { id: string; family: string }) => {
      if (ref.family !== 'Other') throw renderError('resource.font_missing', ref.id);
      return { ...(await file('NotoSans')), substitute: { weight: 400, style: 'normal' } };
    },
    fallbackFonts: async () => [],
  } as unknown as ResourceProvider;

  test('replaces a missing font with a fallback family and says so once', async () => {
    const style = resolveStyle(template, { fallback: ['Gone', 'Other'], weight: 700 });
    const needs = [
      { text: 'a', style },
      { text: 'b', style: { ...style, fallback: ['Zed', 'Other'] } },
    ];
    const fonts = await loadFonts(template, partial, needs);
    expect(fonts.chain(style).map((font) => font.id)).toEqual(['NotoSans']);
    expect(fonts.warnings.map(({ code, path }) => [code, path])).toEqual([
      ['resource.face_substituted', 'NotoSans'],
      ['resource.font_missing', 'f'],
      ['resource.font_missing', 'fallback:Gone'],
      ['resource.font_missing', 'fallback:Zed'],
    ]);
    // The same warnings in the same order, whichever text comes first.
    const reversed = await loadFonts(template, partial, [...needs].reverse());
    expect(reversed.warnings).toEqual(fonts.warnings);
  });

  test('reads the code of a provider error that carries it itself', async () => {
    const provider = {
      font: async (ref: { family: string }) => {
        if (ref.family === 'Other') return file('NotoSans');
        throw Object.assign(new Error('no such family'), { code: 'resource.font_missing' });
      },
      fallbackFonts: async () => [],
    } as unknown as ResourceProvider;
    const style = resolveStyle(template, { fallback: ['Other'] });
    const fonts = await loadFonts(template, provider, [{ text: 'a', style }]);
    expect(fonts.warnings.map((warning) => warning.code)).toEqual(['resource.font_missing']);
  });

  test('warns of a script fallback that is another face', async () => {
    const provider = {
      font: () => file('NotoSans'),
      fallbackFonts: async (script: string) =>
        script === 'Deva'
          ? [
              {
                ...(await file('NotoSansDevanagari')),
                substitute: { weight: 400, style: 'normal' },
              },
            ]
          : [],
    } as unknown as ResourceProvider;
    const style = resolveStyle(template, { weight: 700 });
    const fonts = await loadFonts(template, provider, [{ text: 'क', style }]);
    expect(fonts.warnings.map(({ code, path }) => [code, path])).toEqual([
      ['resource.face_substituted', 'NotoSansDevanagari'],
    ]);
  });

  test('fails when no font of a style is left, or for another reason', async () => {
    const style = resolveStyle(template, undefined);
    const needs = [{ text: 'a', style }];
    await expect(loadFonts(template, partial, needs)).rejects.toThrow('font_missing');
    const broken = {
      font: async () => {
        throw new Error('disk failed');
      },
    } as unknown as ResourceProvider;
    await expect(loadFonts(template, broken, needs)).rejects.toThrow('disk failed');
  });

  /** A provider whose style font or Devanagari fallback has other embedding flags. */
  const flagged = (style: number, hindi = 0) =>
    ({
      font: async () => {
        const found = await file('NotoSans');
        return { ...found, data: withFlags(found.data, style) };
      },
      fallbackFonts: async (script: string) => {
        if (script !== 'Deva') return [];
        const found = await file('NotoSansDevanagari');
        return [{ ...found, data: withFlags(found.data, hindi) }];
      },
    }) as unknown as ResourceProvider;
  const loadFlagged = (provider: ResourceProvider, text = 'a क') =>
    loadFonts(template, provider, [{ text, style: resolveStyle(template, undefined) }]);

  test('rejects a font that may not be embedded, wherever it is in the chain', async () => {
    for (const provider of [flagged(0x2), flagged(0, 0x2), flagged(0x200)]) {
      await expect(loadFlagged(provider)).rejects.toThrow('resource.font_forbidden');
    }
    // A font no chain needs is not asked about.
    await expect(loadFlagged(flagged(0, 0x2), 'a')).resolves.toBeDefined();
  });

  test('names a font whose permissions cannot be read', async () => {
    const provider = {
      font: async () => {
        const found = await file('NotoSans');
        // HarfBuzz still reads a font whose permission table says it is too short.
        const data = found.data.slice();
        const view = new DataView(data.buffer);
        for (let record = 12; record < 12 + view.getUint16(4) * 16; record += 16) {
          if (view.getUint32(record) === 0x4f532f32) view.setUint32(record + 12, 9);
        }
        return { ...found, data };
      },
      fallbackFonts: async () => [],
    } as unknown as ResourceProvider;
    await expect(loadFlagged(provider, 'a')).rejects.toThrow('resource.font_invalid');
  });

  test('warns of the conditions a font sets', async () => {
    const fonts = await loadFlagged(flagged(0x4, 0x100));
    expect(fonts.warnings.map(({ code, path }) => [code, path])).toEqual([
      ['resource.font_preview_only', 'NotoSans'],
      ['resource.font_whole', 'NotoSansDevanagari'],
    ]);
  });

  test('does not depend on the order of the text', async () => {
    expect(await asked('।॑')).toEqual(await asked('॑।'));
  });

  test('stops at the first script whose font has the character', async () => {
    const result = await load(['॥'], { Deva: 'NotoSansDevanagari', Beng: 'NotoSansArabic' });
    expect(result.asked).toEqual(['Deva']);
    expect(result.fonts.data.map((file) => file.id)).toEqual(['NotoSans', 'NotoSansDevanagari']);
  });
});
