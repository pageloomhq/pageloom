import { describe, expect, test } from 'bun:test';
import { join } from 'node:path';
import { type Block, build } from '@pageloom/core';
import type { BlockPlugin, PluginRegistry, StoredBlock } from '../contracts/plugin';
import { createMemoryResources } from '../resources/memory';
import { testPlugins } from '../testing/plugins';
import { createFontCache } from '../text/font-cache';
import { createLayoutCache } from '../text/layout-cache';
import type { Script } from '../text/script';
import { layoutDocument, type PdfOptions, writeDocument } from './document';

const assets = join(import.meta.dir, '../../../../assets/fonts');
const font = async (id: string, family: string, file: string, scripts: Script[]) => ({
  id,
  family,
  weight: 400,
  style: 'normal' as const,
  scripts,
  data: await Bun.file(join(assets, file)).bytes(),
});
const resources = await createMemoryResources([
  await font('latin', 'Noto Sans', 'NotoSans-Regular.ttf', ['Latn']),
]);
const subsetter = await Bun.file(
  Bun.resolveSync('harfbuzzjs/dist/harfbuzz-subset.wasm', import.meta.dir),
).bytes();

const template = (body: Block[]) =>
  build.template([build.section(body, {})], {
    fonts: [{ id: 'body', family: 'Noto Sans', source: 'builtin' }],
  });
const paragraphs = (count: number) =>
  Array.from({ length: count }, (_, i) =>
    build.paragraph([build.text(`paragraph ${i} with a few words in it`)], { id: `p${i}` }),
  );

/** A paragraph that shrinks its text to fit a box 20 pt tall, down to 4 pt. */
const fitting: BlockPlugin<StoredBlock> = {
  ...(testPlugins.get('paragraph') as BlockPlugin<StoredBlock>),
  layout(block, { text, style }, width) {
    const runs = (block as unknown as { runs: { text: string }[] }).runs;
    const content = { runs: [{ text: runs.map((run) => run.text).join(''), style }], style };
    const { lines, height } = text.layout(content, width, { height: 20, minSize: 4 });
    return {
      id: block.id,
      kind: 'block',
      type: 'paragraph',
      x: 0,
      y: 0,
      width,
      height,
      lines,
      children: [],
      breaks: [],
      keep: {},
      source: { blockId: block.id, path: block.id },
    };
  },
};
const fitPlugins: PluginRegistry = { get: (type) => (type === 'paragraph' ? fitting : undefined) };

describe('render report', () => {
  test('counts what the document is made of, and names its engine and fonts', async () => {
    const { report, pages } = await layoutDocument(
      template(paragraphs(5)),
      {},
      {
        plugins: testPlugins,
        resources,
      },
    );
    expect(report.engine).toEqual({ version: '0.1.0', profile: '2' });
    expect(report.counts).toMatchObject({
      sections: 1,
      pages: pages.length,
      blocks: 5,
      images: 0,
      pdfPages: 0,
    });
    expect(report.counts.characters).toBeGreaterThan(100);
    expect(report.counts.fonts).toBe(report.fonts.length);
    expect(report.fonts.length).toBeGreaterThan(0);
    for (const file of report.fonts) expect(file.bytes).toBeGreaterThan(1000);
    expect(report.warnings).toEqual([]);
    expect(report.adjustments).toEqual([]);
  });

  test('is the same every time, with or without the caches', async () => {
    const body = paragraphs(8);
    const options = { plugins: testPlugins, resources };
    const plain = await layoutDocument(template(body), {}, options);
    const again = await layoutDocument(template(body), {}, options);
    const cache = createLayoutCache();
    const fontCache = createFontCache({ limit: 50_000_000 });
    const cached = { ...options, layoutCache: cache, fontCache };
    await layoutDocument(template(body), {}, cached);
    const warm = await layoutDocument(template(body), {}, cached);
    expect(cache.stats.hits).toBeGreaterThan(0);
    expect(JSON.stringify(again.report)).toBe(JSON.stringify(plain.report));
    expect(JSON.stringify(warm.report)).toBe(JSON.stringify(plain.report));
    expect(plain.report.timings).toBeUndefined();
  });

  test('reports text that was shrunk to fit, once for each block, at its smallest', async () => {
    const long = build.paragraph(
      [build.text('a long sentence that cannot fit in one line '.repeat(3))],
      {
        id: 'tight',
      },
    );
    const fine = build.paragraph([build.text('ok')], { id: 'fine' });
    const { report } = await layoutDocument(
      template([long, fine]),
      {},
      {
        plugins: fitPlugins,
        resources,
      },
    );
    expect(report.adjustments).toHaveLength(1);
    const [found] = report.adjustments;
    expect(found).toMatchObject({ kind: 'text-shrunk', blockId: 'tight' });
    const scale = found?.kind === 'text-shrunk' ? found.scale : 0;
    expect(scale).toBeGreaterThan(0);
    expect(scale).toBeLessThan(1);
  });

  test('reports text that is taller than its box, even at the smallest size', async () => {
    const huge = build.paragraph([build.text('a very long sentence indeed '.repeat(80))], {
      id: 'huge',
    });
    const fine = build.paragraph([build.text('ok')], { id: 'fine' });
    const { report } = await layoutDocument(
      template([fine, huge]),
      {},
      { plugins: fitPlugins, resources },
    );
    expect(report.adjustments.map(({ kind, blockId }) => [kind, blockId])).toEqual([
      ['text-shrunk', 'huge'],
      ['text-overflow', 'huge'],
    ]);
    const overflow = report.adjustments[1];
    expect(overflow?.kind === 'text-overflow' && overflow.by).toBeGreaterThan(0);
  });

  test('reports the keep rules it had to ignore, in the same words every time', async () => {
    const rows = Array.from({ length: 80 }, () => [null]);
    const body = [
      build.block({ t: 'table', id: 'k', columns: [{}], rows, keepTogether: true } as never),
    ] as Block[];
    const plain = await layoutDocument(template(body), {}, { plugins: testPlugins, resources });
    const again = await layoutDocument(template(body), {}, { plugins: testPlugins, resources });
    expect(plain.report.adjustments).toEqual([
      { kind: 'keep-ignored', blockId: 'k', rule: 'keepTogether', page: 0 },
    ]);
    expect(again.report.adjustments).toEqual(plain.report.adjustments);
  });

  describe('timings', () => {
    // A clock that moves 1 ms each time it is read, so that a stage's time is the reads it makes.
    const ticking = () => {
      let now = 0;
      return () => now++;
    };

    test('are there only if a clock is given, for each stage the layout runs', async () => {
      const { report } = await layoutDocument(
        template(paragraphs(3)),
        {},
        {
          plugins: testPlugins,
          resources,
          clock: ticking(),
        },
      );
      expect(Object.keys(report.timings ?? {}).sort()).toEqual(
        ['displayList', 'layout', 'paginate', 'resolve'].sort(),
      );
      for (const ms of Object.values(report.timings ?? {})) expect(ms).toBeGreaterThan(0);
    });

    test('include the write when the document is written, and leave the rest of the report alone', async () => {
      const options: PdfOptions = { plugins: testPlugins, resources, subsetter };
      const plain = await writeDocument(() => {}, template(paragraphs(3)), {}, options);
      const timed = await writeDocument(
        () => {},
        template(paragraphs(3)),
        {},
        {
          ...options,
          clock: ticking(),
        },
      );
      expect(timed.report.timings?.write).toBeGreaterThan(0);
      const { timings: _, ...rest } = timed.report;
      expect(JSON.stringify(rest)).toBe(JSON.stringify(plain.report));
    });

    test('beforeWrite sees the laid-out pages before any byte, and can stop the write', async () => {
      const chunks: Uint8Array[] = [];
      let seen = -1;
      const stopped = writeDocument(
        (chunk) => void chunks.push(chunk),
        template(paragraphs(3)),
        {},
        {
          plugins: testPlugins,
          resources,
          subsetter,
          beforeWrite: (document) => {
            seen = document.pages.length;
            expect(chunks).toHaveLength(0);
            throw new Error('too many pages');
          },
        },
      );
      await expect(stopped).rejects.toThrow('too many pages');
      expect(seen).toBe(1);
      expect(chunks).toHaveLength(0);
    });
  });
});
