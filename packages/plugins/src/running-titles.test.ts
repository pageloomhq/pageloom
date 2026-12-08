import { describe, expect, test } from 'bun:test';
import { type Block, build, type Run } from '@pageloom/core';
import { render, runsOf } from './testing';

const para = (id: string) => build.paragraph(id, { id }) as Block;
const heading = (id: string, text: string, level: 1 | 2 | 3 | 4 = 1, extra: object = {}) =>
  ({ ...build.block({ t: 'heading', id, level, runs: [build.text(text)] }), ...extra }) as Block;
const brk = (id: string) => build.block({ t: 'pageBreak', id }) as Block;
const title = (level: 1 | 2 | 3): Run => ({ r: 'runningTitle', level });

/** The header's text on each page. */
async function headers(
  body: Block[],
  runs: Run[] = [build.text('['), title(1), build.text('|'), title(2), build.text(']')],
) {
  const header = { default: [build.paragraph(runs, { id: 'head' })] };
  const result = await render(body, {}, 300, { header });
  return result.pages.map((page, index) => {
    const own = new Set(
      runsOf(result, index).filter((run) => (run.y[0] ?? 0) < (page.content[0]?.box.y ?? 300)),
    );
    return [...own].map((run) => run.text).join('');
  });
}

describe('running titles', () => {
  test('show the last heading of their level started on or before the page', async () => {
    const body = [
      para('intro'),
      brk('b1'),
      heading('alpha', 'Alpha'),
      brk('b2'),
      para('more'),
      brk('b3'),
      heading('beta', 'Beta', 2),
      heading('gamma', 'Gamma'),
      heading('deep', 'Deep', 4),
    ];
    expect(await headers(body)).toEqual(['[|]', '[Alpha|]', '[Alpha|]', '[Gamma|Beta]']);
  });

  test('are refused in the body', async () => {
    await expect(render([build.paragraph([title(1)], { id: 'p' }) as Block])).rejects.toThrow(
      'Running titles in the body.',
    );
  });
});
