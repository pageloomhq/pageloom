import { expect, test } from 'bun:test';
import {
  type BaselineFile,
  type BudgetFile,
  findings,
  type Measured,
  median,
  problems,
} from './bench-corpus';

const now = (over: Partial<Measured> = {}): Measured => ({
  ms: 50,
  stages: {},
  memoryMb: 200,
  hash: 'aaa',
  pages: 1,
  ...over,
});
const budgets: BudgetFile = { cases: { a: { maxMs: 100, maxMemoryMb: 400 } }, pending: {} };
const baseline: BaselineFile = { machine: 'm', tolerance: 0.25, cases: { a: now() } };

test('the median of an odd and an even number of values', () => {
  expect(median([3, 1, 2])).toBe(2);
  expect(median([4, 1, 3, 2])).toBe(2.5);
});

test('passes at the baseline and at the budget', () => {
  expect(problems({ a: now() }, budgets, baseline, 'm')).toEqual([]);
  expect(problems({ a: now({ ms: 62 }) }, budgets, baseline, 'm')).toEqual([]);
});

test('fails over a budget, in time and in memory', () => {
  expect(problems({ a: now({ ms: 101 }) }, budgets, baseline, 'x')).toHaveLength(1);
  expect(problems({ a: now({ memoryMb: 401 }) }, budgets, baseline, 'x')).toHaveLength(1);
});

test('fails a time that regressed by more than the tolerance, on the same machine only', () => {
  const slow = now({ ms: 70 });
  expect(problems({ a: slow }, budgets, baseline, 'm')).toHaveLength(1);
  // Another kind of machine: only the budgets count.
  expect(problems({ a: slow }, budgets, baseline, 'other')).toEqual([]);
});

test('fails a changed output, whatever the machine', () => {
  expect(problems({ a: now({ hash: 'bbb' }) }, budgets, baseline, 'other')).toHaveLength(1);
});

test('fails a case with no budget, no baseline, or no measurement', () => {
  expect(problems({ b: now() }, budgets, baseline, 'm').join()).toContain('b: no budget');
  expect(problems({ a: now() }, budgets, undefined, 'm').join()).toContain('no baseline');
  expect(problems({}, budgets, baseline, 'm').join()).toContain('was not measured');
});

test('a time over its budget or baseline is slow, and not broken; a changed output or memory is broken', () => {
  const found = (measured: Measured, machine = 'm') =>
    findings({ a: measured }, budgets, baseline, machine);
  const slow = found(now({ ms: 101 }));
  expect(slow.broken).toEqual([]);
  expect(slow.slow).toHaveLength(2);
  expect(found(now({ hash: 'bbb' })).broken).toHaveLength(1);
  expect(found(now({ memoryMb: 401 })).broken).toHaveLength(1);
  expect(found(now()).slow).toEqual([]);
});
