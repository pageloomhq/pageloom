// "No empty boxes in corpus" (build item 1.1): every sample is set with real glyphs, or is listed
// as waiting for its font or feature.
import { describe, expect, test } from 'bun:test';
import { join } from 'node:path';
import { build } from '@pageloom/core';
import { loadFonts } from '../resolve/fonts';
import { resolveStyle } from '../resolve/style';
import { createMemoryResources, type MemoryFont } from '../resources/memory';
import { firstStrong } from './bidi';
import { shapeLine } from './line';
import { scriptOf } from './script';

const root = join(import.meta.dir, '../../../..');
const assets = join(root, 'assets/fonts');
const manifest: (Omit<MemoryFont, 'id' | 'data'> & { file: string })[] = await Bun.file(
  join(assets, 'manifest.json'),
).json();
const resources = await createMemoryResources(
  await Promise.all(
    manifest.map(async ({ file, family, weight, style, scripts }) => ({
      id: file,
      family,
      weight,
      style,
      scripts,
      data: await Bun.file(join(assets, file)).bytes(),
    })),
  ),
);
const template = build.template([build.section([], { id: 's' })], {
  fonts: [{ id: 'body', family: 'Noto Sans', source: 'builtin' }],
});
const style = resolveStyle(template, undefined);

/** Sets a sample as a document would: its fonts are loaded for its characters. */
async function set(text: string, own = style) {
  const loaded = await loadFonts(template, resources, [{ text, style: own }]);
  const fonts = loaded.chain(own);
  const line = shapeLine(text, { fonts, size: 10, x: 0, y: 0, direction: firstStrong(text) });
  return { ...line, warnings: loaded.warnings };
}

// The scripts whose fonts have a bold face.
const BOLD = ['Arab', 'Cyrl', 'Deva', 'Grek', 'Latn'];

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

  const bold = samples.filter((sample) => BOLD.includes(sample.name));

  test.each(bold)('$name has a glyph for every character in bold', async ({ text }) => {
    const { runs, warnings } = await set(text, { ...style, weight: 700 });
    expect(warnings).toEqual([]);
    for (const run of runs) expect(run.fontId).toContain('-Bold');
  });

  test('has a sample for each script with a bold face', () => {
    expect(bold.map((sample) => sample.name)).toEqual(BOLD);
  });

  test('lists only samples that exist', () => {
    const names = samples.map((sample) => sample.name);
    for (const name of Object.keys(failures)) expect(names).toContain(name);
  });
});
