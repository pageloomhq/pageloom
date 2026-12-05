import { expect, test } from 'bun:test';
import type { DisplayCommand } from '@pageloom/display-list';
import { createDrawBudget } from './drawn';

const line: DisplayCommand = {
  op: 'path',
  path: {
    segments: [
      ['M', 0, 0],
      ['L', 1, 1],
    ],
  },
};

test('what a document draws is counted over every page', () => {
  const count = createDrawBudget(4);
  count(line);
  count({ op: 'save' });
  count(line);
  expect(() => count(line)).toThrow('more lines and shapes');
});
