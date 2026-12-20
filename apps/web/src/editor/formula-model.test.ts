import { expect, test } from 'bun:test';
import { parseLatex } from '@pageloom/core';
import {
  chemBoundaries,
  chemStep,
  ELEMENTS,
  elementCell,
  elementNear,
  type FormulaMark,
  hitFormula,
  keyPath,
  pathKey,
  rowKeys,
} from './formula-model';

test('row keys name every row by its path, and read back', () => {
  const parsed = parseLatex('\\frac{a}{b^2}');
  if (!parsed.ok) throw new Error(parsed.error.message);
  const keys = [...rowKeys(parsed.tree).values()];
  expect(keys).toEqual(['', '0.0', '0.1', '0.1/1.0']);
  for (const key of keys) expect(pathKey(keyPath(key))).toBe(key);
});

test('a click goes to the innermost row under it, at the nearest caret place', () => {
  const marks: FormulaMark[] = [
    { row: '', index: -1, x: 0, top: 0, bottom: 30, width: 40 },
    { row: '', index: 0, x: 0, top: 0, bottom: 30 },
    { row: '', index: 1, x: 40, top: 0, bottom: 30 },
    { row: '0.0', index: -1, x: 10, top: 0, bottom: 12, width: 20 },
    { row: '0.0', index: 0, x: 10, top: 0, bottom: 12 },
    { row: '0.0', index: 1, x: 30, top: 0, bottom: 12 },
    { row: '0.1', index: -1, x: 10, top: 18, bottom: 30, width: 20 },
    { row: '0.1', index: 0, x: 10, top: 18, bottom: 30 },
  ];
  expect(hitFormula(marks, 28, 5)).toEqual({ path: [[0, 0]], index: 1 });
  expect(hitFormula(marks, 12, 25)).toEqual({ path: [[0, 1]], index: 0 });
  expect(hitFormula(marks, 39, 15)).toEqual({ path: [], index: 1 });
  expect(hitFormula(marks, 400, 400)).toEqual({ path: [], index: 1 });
});

test('chemistry caret: arrows with conditions, scripts, states and commands are one step', () => {
  const text = '2H2 + O2 ->[\\Delta][Pt] 2H2O(l) + Fe^{3+}';
  const places = chemBoundaries(text);
  const step = (at: number) => text.slice(at, chemStep(text, at, 1));
  const arrowAt = text.indexOf('->');
  expect(step(arrowAt)).toBe('->[\\Delta][Pt]');
  expect(step(text.indexOf('(l)'))).toBe('(l)');
  expect(step(text.indexOf('^'))).toBe('^{3+}');
  expect(step(0)).toBe('2');
  expect(places.at(-1)).toBe(text.length);
  expect(chemStep(text, arrowAt + '->[\\Delta][Pt]'.length, -1)).toBe(arrowAt);
  expect(chemStep('SO4^2-', 3, 1)).toBe(6);
  expect(chemStep('x', 0, -1)).toBe(0);
});

test('periodic table cells and arrow moves', () => {
  expect(ELEMENTS).toHaveLength(118);
  expect(elementCell(26)).toEqual([4, 8]); // Fe
  expect(elementCell(57)).toEqual([9, 3]); // La in the lanthanide row
  expect(elementNear(26, 0, 1)).toBe(27); // Fe -> Co
  expect(elementNear(26, 1, 0)).toBe(44); // Fe -> Ru
  expect(elementNear(1, 0, 1)).toBe(2); // H -> He across the gap
  expect(elementNear(118, 0, 1)).toBe(118);
});
