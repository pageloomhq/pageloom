import { describe, expect, test } from 'bun:test';
import { join } from 'node:path';
import { extensionsOf, isAttached, isIgnorable, scriptOf } from './script';

const source = join(import.meta.dir, '../../../../assets/unicode/17.0.0');

/** The value of each code point a property file names. Read here apart from the generator. */
async function property(file: string): Promise<Map<number, string[]>> {
  const found = new Map<number, string[]>();
  for (const line of (await Bun.file(join(source, file)).text()).split('\n')) {
    const match = /^([0-9A-F]+)(?:\.\.([0-9A-F]+))?\s*;\s*([^#]*?)\s*(?:#|$)/.exec(line);
    if (!match) continue;
    const [, from = '', to = from, value = ''] = match;
    for (let code = parseInt(from, 16); code <= parseInt(to, 16); code++) {
      found.set(code, [...(found.get(code) ?? []), value]);
    }
  }
  return found;
}

const aliases = new Map(
  [
    ...(await Bun.file(join(source, 'PropertyValueAliases.txt')).text()).matchAll(
      /^sc *; *(\w+) *; *(\w+)/gm,
    ),
  ].map(([, code, name]) => [name as string, code as string]),
);
const scripts = await property('Scripts.txt');
const extensions = await property('ScriptExtensions.txt');
const core = await property('DerivedCoreProperties.txt');
const categories = await property('DerivedGeneralCategory.txt');
const MAX = 0x10ffff;

const DRAWN = [0x115f, 0x1160, 0x3164, 0xffa0];
const EXTRA = (code: number) => code === 0x200d || (code >= 0x1f3fb && code <= 0x1f3ff);

describe('the Unicode tables', () => {
  test('agree with the source files for every code point', () => {
    const wrong: string[] = [];
    for (let code = 0; code <= MAX; code++) {
      const name = scripts.get(code)?.[0];
      const script =
        name && !['Common', 'Inherited'].includes(name) ? aliases.get(name) : undefined;
      const marks = ['Mn', 'Mc', 'Me'].includes(categories.get(code)?.[0] ?? '');
      const properties = core.get(code) ?? [];
      const attached = marks || properties.includes('Grapheme_Extend') || EXTRA(code);
      const ignorable =
        properties.includes('Default_Ignorable_Code_Point') && !DRAWN.includes(code);
      if (
        scriptOf(code) !== script ||
        extensionsOf(code)?.join(' ') !== extensions.get(code)?.[0] ||
        isAttached(code) !== attached ||
        isIgnorable(code) !== ignorable
      ) {
        wrong.push(code.toString(16));
      }
    }
    expect(wrong).toEqual([]);
  }, 60_000);

  test('know characters at the edges of ranges', () => {
    expect([0x40, 0x41, 0x5a, 0x5b].map(scriptOf)).toEqual([undefined, 'Latn', 'Latn', undefined]);
    expect(scriptOf(0)).toBeUndefined();
    expect(scriptOf(MAX)).toBeUndefined();
    expect(scriptOf(0x4eba)).toBe('Hani');
    expect(scriptOf(0x10900)).toBe('Phnx');
    expect(extensionsOf(0x964)).toContain('Beng');
    expect(isAttached(0x94d)).toBe(true);
    expect(isIgnorable(0xad)).toBe(true);
    expect(isIgnorable(0x3164)).toBe(false);
  });
});
