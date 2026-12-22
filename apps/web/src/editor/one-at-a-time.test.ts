import { expect, test } from 'bun:test';
import { oneAtATime } from './one-at-a-time';

const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

test('changes made during a run are taken together in one more', async () => {
  let value = 0;
  const seen: number[] = [];
  const finish: (() => void)[] = [];
  const ask = oneAtATime(async () => {
    seen.push(value);
    await new Promise<void>((resolve) => finish.push(resolve));
  });
  ask();
  for (value = 1; value < 5; value += 1) ask();
  expect(seen).toEqual([0]);
  finish.shift()?.();
  await settle();
  expect(seen).toEqual([0, 5]);
  finish.shift()?.();
  await settle();
  expect(seen).toEqual([0, 5]);
  ask();
  expect(seen).toHaveLength(3);
});
