import { expect, test } from 'bun:test';
import { overBudget } from './check-size';

test('passes at the budget', () => {
  expect(overBudget({ 'packages/a': 100 }, { 'packages/a': 100 })).toEqual([]);
});

test('fails above the budget', () => {
  expect(overBudget({ 'packages/a': 101 }, { 'packages/a': 100 })).toHaveLength(1);
});

test('fails when a measured package has no budget', () => {
  expect(overBudget({ 'packages/a': 1 }, {})).toHaveLength(1);
});
