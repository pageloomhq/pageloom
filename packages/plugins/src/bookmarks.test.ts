import { describe, expect, test } from 'bun:test';
import { join } from 'node:path';
import { type Block, build } from '@pageloom/core';
import { generatePdf } from '@pageloom/engine';
import { builtinPlugins } from './registry';
import { render, resources } from './testing';

const harfbuzz = Bun.resolveSync('harfbuzzjs', import.meta.dir);
const subsetter = await Bun.file(join(harfbuzz, '../harfbuzz-subset.wasm')).bytes();

const heading = (
  id: string,
  text: string,
  level: 1 | 2 | 3 | 4 | 5 | 6,
  bookmark?: boolean | string,
) =>
  build.block({
    t: 'heading',
    id,
    level,
    runs: [{ r: 'text', text }],
    ...(bookmark !== undefined && { bookmark }),
  } as never);
const outline = async (blocks: Block[], height = 600) => (await render(blocks, {}, height)).outline;

describe('bookmarks', () => {
  test('lists the blocks that ask for one in order, headings at their level', async () => {
    const found = await outline([
      heading('a', 'One', 1, true),
      heading('x', 'Not asked', 1),
      heading('b', 'One point one', 2, true),
      heading('c', 'Two', 1, 'Chapter two'),
    ]);
    expect(found.map(({ title, level, blockId, page }) => [title, level, blockId, page])).toEqual([
      ['One', 1, 'a', 1],
      ['One point one', 2, 'b', 1],
      ['Chapter two', 1, 'c', 1],
    ]);
  });

  test('takes the page each stands on, and a title for a block that is no heading', async () => {
    const filler = Array.from({ length: 10 }, (_, i) => build.paragraph(`f${i}`));
    const captioned = build.block({
      t: 'paragraph',
      id: 'fig',
      runs: [{ r: 'text', text: 'picture' }],
      bookmark: true,
      caption: {
        kind: 'figure',
        position: 'below',
        numbered: false,
        runs: [{ r: 'text', text: 'The device' }],
      },
    } as never);
    const named = build.block({
      t: 'paragraph',
      id: 'p',
      runs: [{ r: 'text', text: 'x' }],
      bookmark: 'Appendix',
    } as never);
    const found = await outline([heading('h', 'Start', 2, true), ...filler, captioned, named], 100);
    expect(found.map((entry) => [entry.title, entry.level])).toEqual([
      ['Start', 2],
      ['The device', 3],
      ['Appendix', 4],
    ]);
    expect(found[1]?.page).toBeGreaterThan(1);
  });

  test('refuses a bookmark with no title to take, and an empty one', async () => {
    const plain = build.block({
      t: 'paragraph',
      id: 'p',
      runs: [{ r: 'text', text: 'x' }],
      bookmark: true,
    } as never);
    await expect(render([plain])).rejects.toThrow('heading or a caption');
    await expect(render([heading('h', ' ', 1, true)])).rejects.toThrow('empty');
  });

  test('is written to the PDF, with the titles and a place on the pages', async () => {
    const template = build.template(
      [build.section([heading('a', 'Intro', 1, true), heading('b', 'Detail', 2, true)], {})],
      { fonts: [{ id: 'body', family: 'Noto Sans', source: 'builtin' }] },
    );
    const pdf = await generatePdf(template, {}, { plugins: builtinPlugins, resources, subsetter });
    const text = new TextDecoder('latin1').decode(pdf);
    expect(text).toContain('/Type /Outlines');
    expect(text).toContain('/PageMode /UseOutlines');
    expect(text.match(/\/Dest \[/g)).toHaveLength(2);
  });
});
