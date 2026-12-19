import { expect, test } from 'bun:test';
import { parseLatex } from '@pageloom/core';
import { type FormulaMark, hitFormula, keyPath, pathKey, rowKeys } from './formula-model';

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
