import { describe, expect, test } from 'bun:test';
import { type Block, build } from '@pageloom/core';
import { render, runsOf } from './testing';

const lines = (count: number) =>
  Array.from(
    { length: count },
    (_, i) => ({ ...build.paragraph(`Line ${i + 1}`), id: `p${i}` }) as Block,
  );
const numbersOf = (result: Awaited<ReturnType<typeof render>>, page = 0) =>
  runsOf(result, page)
    .filter((run) => /^\d+$/.test(run.text))
    .map((run) => ({ text: run.text, x: run.x[0] as number, y: run.y[0] as number }));

describe('line numbers (adr/0181)', () => {
  test('number each body line in the margin, on its baseline', async () => {
    const result = await render(lines(3), {}, 600, { lineNumbers: { distance: 4 } } as never);
    const numbers = numbersOf(result);
    expect(numbers.map((n) => n.text)).toEqual(['1', '2', '3']);
    const text = runsOf(result).filter((run) => run.text.startsWith('Line'));
    for (const [i, n] of numbers.entries()) {
      expect(n.y).toBeCloseTo(text[i]?.y[0] as number, 3);
      expect(n.x).toBeLessThan(6);
      expect(n.x).toBeGreaterThan(0);
    }
  });

  test('stay on the page when the margin is narrower than their distance', async () => {
    // The margin is 10 pt; the default distance of 18 pt would put them off the page.
    const result = await render(lines(12), {}, 600, { lineNumbers: {} } as never);
    const numbers = numbersOf(result);
    expect(numbers.map((n) => n.text)).toContain('12');
    for (const n of numbers) {
      expect(n.x).toBeGreaterThanOrEqual(0);
      expect(n.x).toBeLessThan(10);
    }
  });

  test('show every n-th, and run on across pages unless they restart', async () => {
    const tall = lines(80);
    const every = await render(tall, {}, 300, {
      lineNumbers: { every: 5, restart: 'section' },
    } as never);
    expect(numbersOf(every)[0]?.text).toBe('5');
    const second = numbersOf(every, 1).map((n) => Number(n.text));
    expect(second[0]).toBeGreaterThan(5);
    expect(second.every((n) => n % 5 === 0)).toBe(true);
    const restart = await render(tall, {}, 300, { lineNumbers: {} } as never);
    expect(numbersOf(restart, 1)[0]?.text).toBe('1');
  });

  test('are not drawn without the setting', async () => {
    expect(numbersOf(await render(lines(3)))).toEqual([]);
  });
});
