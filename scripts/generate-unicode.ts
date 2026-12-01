// Writes the engine's Unicode tables from the files in assets/unicode.
// bun run scripts/generate-unicode.ts
import { join } from 'node:path';

const root = join(import.meta.dir, '..');
export const SOURCE = join(root, 'assets/unicode/17.0.0');
export const OUTPUT = join(root, 'packages/engine/src/text/unicode-data.ts');

const FILES = {
  'Scripts.txt': '9f5e50d3abaee7d6ce09480f325c706f485ae3240912527e651954d2d6b035bf',
  'ScriptExtensions.txt': 'ec2107e58825a1586acee8e0911ce18260394ac8b87e535ca325f1ccbeb06bc6',
  'PropertyValueAliases.txt': '64e9a5f76f7a1e8b5a47d6a1f9a26522a251208f5276bdfa1559dac7cf2e827a',
  'DerivedCoreProperties.txt': '24c7fed1195c482faaefd5c1e7eb821c5ee1fb6de07ecdbaa64b56a99da22c08',
  'DerivedGeneralCategory.txt': 'd62e5bab70ca74f099343f71224fa051cb1fdd61a1ab45c0488c44cfc0b6102e',
};

// Shared between scripts, and characters Unicode has not assigned.
const NO_SCRIPT = new Set(['Zyyy', 'Zinh', 'Zzzz']);
// Joiner and emoji modifiers: they belong to the character before them, which no property says.
const ALSO_ATTACHED: Range[] = [
  [0x200d, 0x200d],
  [0x1f3fb, 0x1f3ff],
];
// Hangul fillers: ignorable by default, but fonts draw them.
const DRAWN = new Set([0x115f, 0x1160, 0x3164, 0xffa0]);

type Range = [from: number, to: number];
type Valued = [from: number, to: number, value: string];

async function read(name: keyof typeof FILES): Promise<string> {
  const bytes = await Bun.file(join(SOURCE, name)).bytes();
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  const hex = Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
  if (hex !== FILES[name]) throw new Error(`${name} is not the expected file: ${hex}`);
  return new TextDecoder().decode(bytes);
}

/** The ranges of a property file, with the field after the code points. */
function entries(file: string): Valued[] {
  return file.split('\n').flatMap((line): Valued[] => {
    const [codes, value] = (line.split('#')[0] ?? '').split(';').map((field) => field.trim());
    if (!codes || !value) return [];
    const [from = '', to = from] = codes.split('..');
    return [[Number.parseInt(from, 16), Number.parseInt(to, 16), value]];
  });
}

/** Sorted, with neighbouring ranges of one value joined. */
function merge(ranges: Valued[]): Valued[] {
  const merged: Valued[] = [];
  for (const [from, to, value] of [...ranges].sort((a, b) => a[0] - b[0])) {
    const last = merged.at(-1);
    if (last && from <= last[1] + 1 && last[2] === value) last[1] = Math.max(last[1], to);
    else if (last && from <= last[1]) throw new Error(`ranges overlap at ${from.toString(16)}`);
    else merged.push([from, to, value]);
  }
  return merged;
}

const set = (ranges: Range[]) => {
  const codes = new Set<number>();
  for (const [from, to] of ranges) for (let code = from; code <= to; code++) codes.add(code);
  return merge([...codes].map((code): Valued => [code, code, '']));
};

// Each range as its distance from the one before, its length less one and its value, in base 36.
function encode(ranges: Valued[], values?: string[]): string {
  let end = -1;
  return ranges
    .map(([from, to, value]) => {
      const numbers = [from - end - 1, to - from];
      if (values) numbers.push(values.indexOf(value));
      end = to;
      return numbers.map((n) => n.toString(36)).join('.');
    })
    .join(' ');
}

export async function generate(): Promise<string> {
  const codes = new Map(
    (await read('PropertyValueAliases.txt')).split('\n').flatMap((line) => {
      const [property, code, name] = (line.split('#')[0] ?? '').split(';').map((f) => f.trim());
      return property === 'sc' && code && name ? [[name, code] as const] : [];
    }),
  );
  const scripts = merge(
    entries(await read('Scripts.txt')).flatMap(([from, to, name]): Valued[] => {
      const code = codes.get(name);
      if (!code) throw new Error(`unknown script: ${name}`);
      return NO_SCRIPT.has(code) ? [] : [[from, to, code]];
    }),
  );
  const extensions = merge(entries(await read('ScriptExtensions.txt')));
  const names = [...new Set(scripts.map((range) => range[2]))].sort();
  const lists = [...new Set(extensions.map((range) => range[2]))].sort();

  const core = entries(await read('DerivedCoreProperties.txt'));
  const marks = entries(await read('DerivedGeneralCategory.txt')).filter(([, , category]) =>
    ['Mn', 'Mc', 'Me'].includes(category),
  );
  const ranges = (found: Valued[]) => found.map(([from, to]): Range => [from, to]);
  const attached = set([
    ...ranges(marks),
    ...ranges(core.filter(([, , property]) => property === 'Grapheme_Extend')),
    ...ALSO_ATTACHED,
  ]);
  const ignorable = set(
    ranges(core.filter(([, , property]) => property === 'Default_Ignorable_Code_Point')),
  );
  const hidden = set(
    ignorable.flatMap(([from, to]): Range[] =>
      Array.from({ length: to - from + 1 }, (_, i) => from + i)
        .filter((code) => !DRAWN.has(code))
        .map((code): Range => [code, code]),
    ),
  );

  const text = (name: string, value: string) => `export const ${name} =\n  '${value}';\n`;
  return [
    '// Generated by scripts/generate-unicode.ts from the Unicode Character Database 17.0.0',
    '// Copyright © 1991-2026 Unicode, Inc. Unicode License v3: the copyright and permission notice',
    '// is in assets/unicode/17.0.0/LICENSE.txt. Do not edit.\n',
    '/** ISO 15924 codes, in the order the script ranges number them. */',
    text('SCRIPT_NAMES', names.join(' ')),
    '/** Sets of scripts that characters are used in, in the order the extension ranges number them. */',
    text('EXTENSION_LISTS', lists.join(',')),
    text('SCRIPT_RANGES', encode(scripts, names)),
    text('EXTENSION_RANGES', encode(extensions, lists)),
    text('ATTACHED_RANGES', encode(attached)),
    text('IGNORABLE_RANGES', encode(hidden)),
  ].join('\n');
}

if (import.meta.main) {
  await Bun.write(OUTPUT, await generate());
  console.log(`wrote ${OUTPUT}`);
}
