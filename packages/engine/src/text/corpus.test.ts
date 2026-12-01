// "No empty boxes in corpus" (build item 1.1): every sample is set with real glyphs, or is listed
// as waiting for its font or feature.
import { describe, expect, test } from 'bun:test';
import { join } from 'node:path';
import { build } from '@pageloom/core';
import { loadFonts } from '../resolve/fonts';
import { resolveStyle } from '../resolve/style';
import { createMemoryResources } from '../resources/memory';
import { firstStrong } from './bidi';
import { shapeLine } from './line';
import { scriptOf } from './script';

const root = join(import.meta.dir, '../../../..');
const FONTS = [
  ['Noto Sans', 'NotoSans', ['Latn', 'Grek', 'Cyrl']],
  ['Noto Sans Devanagari', 'NotoSansDevanagari', ['Deva']],
  ['Noto Sans Arabic', 'NotoSansArabic', ['Arab']],
] as const;
const resources = await createMemoryResources(
  await Promise.all(
    FONTS.map(async ([family, id, scripts]) => ({
      id,
      family,
      scripts,
      weight: 400,
      style: 'normal' as const,
      data: await Bun.file(join(root, `assets/fonts/${id}-Regular.ttf`)).bytes(),
    })),
  ),
);
const template = build.template([build.section([], { id: 's' })], {
  fonts: [{ id: 'body', family: 'Noto Sans', source: 'builtin' }],
});
const style = resolveStyle(template, undefined);

/** Sets a sample as a document would: its fonts are loaded for its characters. */
async function set(text: string) {
  const fonts = (await loadFonts(template, resources, [{ text, style }])).chain(style);
  return shapeLine(text, { fonts, size: 10, x: 0, y: 0, direction: firstStrong(text) });
}

const directory = join(root, 'tests/corpus/text');
const samples = await Promise.all(
  [...new Bun.Glob('*.txt').scanSync(directory)].sort().map(async (file) => ({
    name: file.slice(0, -'.txt'.length),
    text: (await Bun.file(join(directory, file)).text()).trimEnd(),
  })),
);
const failures: Record<string, string> = await Bun.file(
  join(root, 'tests/corpus/expected-failures.json'),
).json();

describe('corpus', () => {
  test.each(samples)('$name holds text of its script', ({ name, text }) => {
    // Symbols and emoji are shared between scripts.
    if (name === 'Zsym' || name === 'Zsye') return;
    const codes = Array.from(text, (char) => char.codePointAt(0) as number);
    expect(codes.some((code) => scriptOf(code) === name)).toBe(true);
  });

  test.each(samples)('$name has a glyph for every character', async ({ name, text }) => {
    const reason = failures[name];
    if (reason) {
      await expect(set(text)).rejects.toThrow(reason);
      return;
    }
    // Shaping throws on a missing glyph, so this is a sample set without empty boxes.
    const { runs } = await set(text);
    // Nothing of the text is left out.
    const length = runs.reduce((sum, run) => sum + run.text.length, 0);
    expect(length).toBe(text.length);
  });

  test('lists only samples that exist', () => {
    const names = samples.map((sample) => sample.name);
    for (const name of Object.keys(failures)) expect(names).toContain(name);
  });
});
