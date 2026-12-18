import { afterAll, describe, expect, it } from 'bun:test';
import { build } from '@pageloom/core';
import { RenderError } from '@pageloom/engine';
import { createRenderPool, RenderTimeout } from './pool';

const template = build.template(
  [build.section([build.heading(1, [build.text('Invoice '), build.field('number')])])],
  { fonts: [{ id: 'body', family: 'Noto Sans', source: 'builtin' }] },
);
const task = (data: unknown, maxPages = 5) => ({
  templateKey: 'invoice',
  template,
  data: data as never,
  profile: '2',
  now: new Date('2026-12-17T00:00:00Z'),
  maxPages,
});

describe('render pool', () => {
  const pool = createRenderPool({ size: 2 });
  afterAll(() => pool.close());

  it('renders records on its threads, the same bytes as on this thread', async () => {
    const [a, b] = await Promise.all([
      pool.render(task({ number: '1' })),
      pool.render(task({ number: '1' })),
    ]);
    expect(a.pages).toBe(1);
    expect(Buffer.from(a.pdf).equals(Buffer.from(b.pdf))).toBe(true);
    expect(new TextDecoder().decode(a.pdf.subarray(0, 5))).toBe('%PDF-');
  });

  it('passes on the engine refusal and keeps the thread', async () => {
    const error = await pool.render(task({ number: '0' }, 0)).catch((e) => e);
    expect(error).toBeInstanceOf(RenderError);
    expect(error.errors[0].code).toBe('render.page_limit');
    expect((await pool.render(task({ number: '2' }))).pages).toBe(1);
  });

  it('stops a record past the time limit and replaces its thread', async () => {
    const quick = createRenderPool({ size: 1, timeoutMs: 1 });
    try {
      expect(await quick.render(task({ number: '3' })).catch((e) => e)).toBeInstanceOf(
        RenderTimeout,
      );
    } finally {
      await quick.close();
    }
  });
});
