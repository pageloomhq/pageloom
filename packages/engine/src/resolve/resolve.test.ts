import { describe, expect, test } from 'bun:test';
import { build, type TemplateDocument } from '@pageloom/core';
import type { ResourceProvider } from '../contracts/resources';
import { byPreference, extensionsOf } from '../text/script';
import { readPath, textOf } from './data';
import { loadFonts } from './fonts';
import { pageGeometry } from './page';
import { replaceRuns } from './runs';
import { resolveStyle } from './style';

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
  const replaced = replaceRuns(block, { data: { n: 5 } });
  expect(replaced).toMatchObject({ runs: [{ r: 'text', text: '5' }], meta: { r: 'field' } });
  expect(block).toMatchObject({ runs: [{ r: 'field' }] });
  const table = build.table([{ cell: [build.field('x')] }], { id: 't' });
  expect(() => replaceRuns(table, { data: {} })).toThrow('Column cell content');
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
    expect(() => resolveStyle(template, { underline: true })).toThrow('underline');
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

  test('does not depend on the order of the text', async () => {
    expect(await asked('।॑')).toEqual(await asked('॑।'));
  });

  test('stops at the first script whose font has the character', async () => {
    const result = await load(['॥'], { Deva: 'NotoSansDevanagari', Beng: 'NotoSansArabic' });
    expect(result.asked).toEqual(['Deva']);
    expect(result.fonts.data.map((file) => file.id)).toEqual(['NotoSans', 'NotoSansDevanagari']);
  });
});
