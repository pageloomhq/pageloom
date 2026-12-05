import { expect, test } from 'bun:test';
import type { Color, DisplayCommand, DisplayList, Paint } from '../packages/display-list/src/index';
import { checkRun } from '../packages/pdf/src/index';
import {
  COLOUR_LIMIT,
  changeGlyph,
  matches,
  moveGlyph,
  shardOf,
  smallestGlyphs,
  TILE_LIMIT,
  tint,
} from './canvas-check';
import { readResources } from './spike-scripts';
import { loadFonts, rect } from './spike-scripts-doc';

const solid = (color: Color): Paint => ({ kind: 'solid', color });

const text = (fontId: string, size: number, glyphs: number[], x: number[]): DisplayCommand => ({
  op: 'text',
  run: {
    fontId,
    size,
    color: solid([0, 0, 0]),
    text: ' ab'.slice(0, glyphs.length),
    glyphs: Uint16Array.from(glyphs),
    x: Float32Array.from(x),
    y: new Float32Array(glyphs.length).fill(1),
    clusters: Uint32Array.from(glyphs, (_, i) => i),
    direction: 'ltr',
    script: 'Latn',
  },
});

const sheet = (...commands: DisplayCommand[]): DisplayList => ({
  pageSize: { width: 10, height: 10 },
  commands,
  resources: { fonts: [], images: [] },
});

const page = sheet(rect(0, 0, 1, 1, [1, 1, 0]), text('a', 1, [3, 4], [1, 2]));
const run = (p: DisplayList, index = 1) => {
  const command = p.commands[index];
  if (command?.op !== 'text') throw new Error('not text');
  return command.run;
};

test('moves one visible glyph and leaves the original alone', () => {
  const moved = moveGlyph(page, 1, 0);
  expect([...run(moved).x]).toEqual([1, 3]);
  expect([...run(page).x]).toEqual([1, 2]);
  expect(() => moveGlyph(sheet(), 1, 0)).toThrow('no text');
});

test('tints filled paths, or text if there are none', () => {
  const [box] = tint(page).commands;
  const fill = box?.op === 'path' && box.fill?.kind === 'solid' ? box.fill.color : [];
  expect(fill[0]).toBeLessThan(1);
  expect(fill[2]).toBeGreaterThan(0);
  expect(run(tint(page)).color).toEqual(solid([0, 0, 0]));
  const plain = run(tint(sheet(...page.commands.slice(1))), 0).color;
  expect(plain.kind === 'solid' && plain.color[0]).toBeGreaterThan(0);
});

test('removes or moves one chosen glyph, keeping the run drawable', () => {
  const at = { item: 1, glyph: 0 };
  const removed = changeGlyph(page, at);
  expect([...run(removed).glyphs]).toEqual([4]);
  expect(() => checkRun(run(removed))).not.toThrow();
  expect(run(changeGlyph(page, at, 1)).x[0]).toBe(2);
  expect(run(page).glyphs).toHaveLength(2);
  expect(() => changeGlyph(page, { item: 0, glyph: 0 })).toThrow('no such glyph');
});

test('picks the smallest visible glyphs first', async () => {
  const fonts = loadFonts((await readResources()).fonts);
  const [latin] = fonts;
  const ids = [...' W.'].map(
    (char) => latin?.font.nominalGlyph(char.codePointAt(0) as number) as number,
  );
  const found = smallestGlyphs(sheet(text(latin?.id ?? '', 10, ids, [0, 1, 2])), fonts, 5);
  // The space has no outline.
  expect(found.map((glyph) => glyph.glyph)).toEqual([2, 1]);
});

test('fails on either limit', () => {
  const clean = { differing: 0, worstTile: 0, worstColour: 0 };
  expect(matches(clean)).toBe(true);
  const limits = { ...clean, worstTile: TILE_LIMIT, worstColour: COLOUR_LIMIT };
  expect(matches(limits)).toBe(true);
  expect(matches({ ...limits, worstTile: TILE_LIMIT + 1 })).toBe(false);
  expect(matches({ ...limits, worstColour: COLOUR_LIMIT + 0.1 })).toBe(false);
});

test('the shards of the cases share none and miss none', () => {
  const cases = Array.from({ length: 10 }, (_, i) => i);
  const parts = [1, 2, 3].map((part) => shardOf(cases, [`--shard=${part}/3`]));
  expect(parts.flat().sort((a, b) => a - b)).toEqual(cases);
  expect(parts.map((part) => part.length)).toEqual([4, 3, 3]);
  expect(shardOf(cases, ['--report'])).toEqual(cases);
});

test('a shard that would check nothing is an error', () => {
  for (const shard of ['--shard=0/3', '--shard=4/3', '--shard=1/0', '--shard=3', '--shard']) {
    expect(() => shardOf([1, 2], [shard])).toThrow('shard');
  }
  expect(() => shardOf([1, 2], ['--shard=3/3'])).toThrow('shard');
});
