import { expect, test } from 'bun:test';
import { join } from 'node:path';
import { parseLatex } from '@pageloom/core';
import { loadFont } from '../text/shape';
import { mathFont } from './font';
import { layoutMath, type MathBox } from './layout';

const data = new Uint8Array(
  await Bun.file(
    join(import.meta.dir, '../../../../assets/fonts/NotoSansMath-Regular.ttf'),
  ).arrayBuffer(),
);
const font = mathFont({ id: 'math', data }, loadFont({ id: 'math', data }));
if (!font) throw new Error('no MATH table');
const SIZE = 10;
const SCRIPT = (SIZE * font.constants.scriptPercentScaleDown) / 100;

const ce = (text: string): MathBox => {
  const parsed = parseLatex(`\\ce{${text}}`);
  if (!parsed.ok) throw new Error(parsed.error.message);
  return layoutMath(parsed.tree, { font, size: SIZE });
};
const glyphs = (box: MathBox) => box.items.filter((item) => item.k === 'glyph');
const find = (box: MathBox, text: string) => glyphs(box).filter((g) => g.text === text);

test('elements are upright units; counts are smaller and lowered', () => {
  const box = ce('H2O');
  expect(glyphs(box).map((g) => g.text)).toEqual(['H', '2', 'O']);
  const [two] = find(box, '2');
  expect(two?.size).toBeCloseTo(SCRIPT, 5);
  expect(two?.y).toBeLessThan(0);
  const [o] = find(box, 'O');
  expect(o?.size).toBe(SIZE);
  expect(o?.y).toBe(0);
});

test('a leading coefficient stays full size on the baseline', () => {
  const [two] = find(ce('2H2O'), '2');
  expect(two?.size).toBe(SIZE);
  expect(two?.y).toBe(0);
});

test('a charge is raised; a minus is drawn as U+2212; count and charge share the base', () => {
  const box = ce('SO4^2-');
  const [four] = find(box, '4');
  const [two] = find(box, '2');
  const [minus] = find(box, '−');
  expect(four?.y).toBeLessThan(0);
  expect(two?.y).toBeGreaterThan(0);
  expect(minus?.y).toBeGreaterThan(0);
  // Stacked: the charge starts where the count starts.
  expect(two?.x).toBeCloseTo(four?.x ?? Number.NaN, 5);
});

test('isotopes put the mass and atomic number before the element, right-aligned', () => {
  const box = ce('^{14}_{6}C');
  const [c] = find(box, 'C');
  const six = find(box, '6')[0];
  const four = find(box, '4')[0];
  expect(six && four && c).toBeTruthy();
  expect(six?.y).toBeLessThan(0);
  expect(four?.y).toBeGreaterThan(0);
  expect(six?.x).toBeLessThan(c?.x ?? 0);
  // Right-aligned: both numbers end at the same x.
  expect((four?.x ?? 0) + 0).toBeCloseTo(six?.x ?? Number.NaN, 5);
});

test('arrows stretch over their conditions, which sit above and below', () => {
  const plain = ce('A -> B');
  const labelled = ce('A ->[heat][catalyst] B');
  expect(labelled.width).toBeGreaterThan(plain.width);
  const [h] = find(labelled, 'h');
  const [cat] = find(labelled, 'c');
  expect(h?.y).toBeGreaterThan(0);
  expect(cat?.y).toBeLessThan(0);
  expect(h?.size).toBeCloseTo(SCRIPT, 5);
  expect(find(ce('A <=> B'), '⇌').length).toBe(1);
});

test('plus, hydrate dot, gas and precipitate', () => {
  const box = ce('CuSO4*5H2O');
  expect(find(box, '⋅').length).toBe(1);
  expect(find(ce('A + B'), '+').length).toBe(1);
  expect(find(ce('CO2 ^'), '↑').length).toBe(1);
  expect(find(ce('AgCl v'), '↓').length).toBe(1);
});

test('states are set smaller than the formula', () => {
  const box = ce('NaCl(aq)');
  const [a] = find(box, 'a').slice(-1);
  expect(a?.size).toBeCloseTo(SIZE * 0.85, 5);
});

test('layout is deterministic', () => {
  const text = '2H2 + O2 ->[\\Delta] 2H2O(l)';
  expect(JSON.stringify(ce(text))).toBe(JSON.stringify(ce(text)));
});
