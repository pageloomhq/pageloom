import { describe, expect, test } from 'bun:test';
import { join } from 'node:path';
import { type Block, build } from '@pageloom/core';
import { encodeDisplayList } from '@pageloom/display-list';
import fc from 'fast-check';
import { createMemoryResources } from '../resources/memory';
import { testPlugins } from '../testing/plugins';
import { createFontCache } from '../text/font-cache';
import { createLayoutCache } from '../text/layout-cache';
import type { Script } from '../text/script';
import { type LaidOutDocument, layoutDocument } from './document';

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
  await font('devanagari', 'Noto Sans Devanagari', 'NotoSansDevanagari-Regular.ttf', ['Deva']),
  await font('arabic', 'Noto Sans Arabic', 'NotoSansArabic-Regular.ttf', ['Arab']),
]);
const fontCache = createFontCache({ limit: 100_000_000 });

const doc = (texts: readonly string[]) =>
  build.template(
    [
      build.section(
        texts.map((text, i): Block => build.paragraph([build.text(text)], { id: `p${i}` })),
        {},
      ),
    ],
    { fonts: [{ id: 'body', family: 'Noto Sans', source: 'builtin' }] },
  );

/** Everything a layout holds, as text: typed arrays as lists, so that any difference shows. */
const snapshot = (result: LaidOutDocument) =>
  JSON.stringify(
    {
      pages: result.pages,
      trace: result.trace,
      warnings: result.warnings,
      lists: result.displayLists.map((list) => [...encodeDisplayList(list)]),
    },
    (_, value) => (ArrayBuffer.isView(value) ? Array.from(value as unknown as number[]) : value),
  );

const lay = (texts: readonly string[], layoutCache?: ReturnType<typeof createLayoutCache>) =>
  layoutDocument(
    doc(texts),
    {},
    {
      plugins: testPlugins,
      resources,
      fontCache,
      ...(layoutCache && { layoutCache }),
    },
  );

/** Which of the scripts that have a font of their own the texts use. */
const scriptsOf = (texts: readonly string[]) =>
  [/[\u0600-\u06ff]/, /[\u0900-\u097f]/]
    .map((script) => texts.some((text) => script.test(text)))
    .join();

const words = ['alpha', 'beta', 'gamma', 'مرحبا', 'عالم', 'नमस्ते', 'दुनिया', 'office', '123', 'x'];
const sentence = fc
  .array(fc.constantFrom(...words), { minLength: 1, maxLength: 60 })
  .map((parts) => parts.join(' '));

describe('layout cache', () => {
  test('a second layout of the same document finds all its text', async () => {
    const cache = createLayoutCache();
    const texts = ['one two three', 'مرحبا بالعالم', 'नमस्ते दुनिया'];
    const first = await lay(texts, cache);
    const { misses } = cache.stats;
    expect(misses).toBeGreaterThan(0);
    expect(cache.stats.hits).toBe(0);
    const second = await lay(texts, cache);
    expect(cache.stats.misses).toBe(misses);
    expect(cache.stats.hits).toBe(misses);
    expect(snapshot(second)).toBe(snapshot(first));
  });

  test('the same font file under another ID gets runs that name that ID', async () => {
    const cache = createLayoutCache();
    const as = async (id: string) => {
      const own = await createMemoryResources([
        await font(id, 'Brand Sans', 'NotoSans-Regular.ttf', ['Latn']),
      ]);
      const template = build.template([build.section([build.paragraph('Same text')], {})], {
        fonts: [{ id: 'body', family: 'Brand Sans', source: 'upload' }],
      });
      return layoutDocument(
        template,
        {},
        {
          plugins: testPlugins,
          resources: own,
          fontCache,
          layoutCache: cache,
        },
      );
    };
    await as('font-a');
    const second = await as('font-b');
    const fresh = await layoutDocument(
      build.template([build.section([build.paragraph('Same text')], {})], {
        fonts: [{ id: 'body', family: 'Brand Sans', source: 'upload' }],
      }),
      {},
      {
        plugins: testPlugins,
        resources: await createMemoryResources([
          await font('font-b', 'Brand Sans', 'NotoSans-Regular.ttf', ['Latn']),
        ]),
        fontCache,
      },
    );
    expect(snapshot(second)).toBe(snapshot(fresh));
    expect(snapshot(second)).not.toContain('font-a');
  });

  test('a change to one paragraph sets only that paragraph again', async () => {
    const cache = createLayoutCache();
    const texts = Array.from({ length: 30 }, (_, i) => `paragraph ${i} with some words`);
    await lay(texts, cache);
    const before = cache.stats.misses;
    await lay(
      texts.map((text, i) => (i === 7 ? `${text} and more` : text)),
      cache,
    );
    // That paragraph's measure and its layout, and nothing else.
    expect(cache.stats.misses - before).toBeLessThanOrEqual(2);
  });

  test('a layout through the cache is the layout without it', async () => {
    const cache = createLayoutCache();
    const texts = ['The quick brown fox', 'مرحبا abc عالم', 'office fi', ''];
    await lay(texts, cache);
    expect(snapshot(await lay(texts, cache))).toBe(snapshot(await lay(texts)));
  });

  test('what a layout does to its result does not reach the next', async () => {
    const cache = createLayoutCache();
    const texts = ['one two three four five'];
    const first = await lay(texts, cache);
    for (const page of first.pages) {
      for (const { box } of page.content) {
        for (const line of box.lines ?? []) {
          line.y += 100;
          line.runs.length = 0;
        }
      }
    }
    expect(snapshot(await lay(texts, cache))).toBe(snapshot(await lay(texts)));
  });

  test('random edits: every layout equals a fresh one, and only edited text is set again', async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.array(sentence, { minLength: 1, maxLength: 12 }),
        fc.array(
          fc.record({
            at: fc.nat(),
            text: sentence,
            kind: fc.constantFrom('change', 'insert', 'remove', 'swap'),
          }),
          { minLength: 1, maxLength: 6 },
        ),
        async (start, edits) => {
          const cache = createLayoutCache();
          const texts = [...start];
          await lay(texts, cache);
          for (const edit of edits) {
            const at = edit.at % texts.length;
            const before = new Set(texts);
            const scriptsBefore = scriptsOf(texts);
            if (edit.kind === 'change') texts[at] = edit.text;
            else if (edit.kind === 'insert') texts.splice(at, 0, edit.text);
            else if (edit.kind === 'remove' && texts.length > 1) texts.splice(at, 1);
            else if (edit.kind === 'swap' && texts.length > 1) {
              const other = (at + 1) % texts.length;
              [texts[at], texts[other]] = [texts[other] as string, texts[at] as string];
            }
            const missesBefore = cache.stats.misses;
            const incremental = await lay(texts, cache);
            const fresh = await lay(texts);
            expect(snapshot(incremental)).toBe(snapshot(fresh));
            // Text that was in the document before is found: only the new texts are set, each for its
            // measure and the widths it is laid out at. A script that enters or leaves the document changes
            // the fonts in every chain, and that sets the rest again, so such an edit is left out of the count.
            const added = texts.filter((text) => !before.has(text)).length;
            const scriptsChanged = scriptsOf(texts) !== scriptsBefore;
            if (!scriptsChanged)
              expect(cache.stats.misses - missesBefore).toBeLessThanOrEqual(4 * added);
            // Whatever the edit, a second layout of the same document sets nothing again.
            const settled = cache.stats.misses;
            await lay(texts, cache);
            expect(cache.stats.misses).toBe(settled);
          }
        },
      ),
      { numRuns: 20 },
    );
  }, 120_000);

  test('a bounded cache forgets the oldest, and still gives the right layout', async () => {
    const cache = createLayoutCache({ limit: 4 });
    const texts = Array.from({ length: 10 }, (_, i) => `paragraph number ${i}`);
    await lay(texts, cache);
    expect(cache.stats.entries).toBeLessThanOrEqual(4);
    expect(snapshot(await lay(texts, cache))).toBe(snapshot(await lay(texts)));
  });

  test('fonts loaded anew are not mistaken for those the cache saw', async () => {
    const cache = createLayoutCache();
    const texts = ['one two three'];
    await lay(texts, cache);
    const hits = cache.stats.hits;
    // No font cache: new font objects, so nothing is found, and nothing wrong is reused.
    const result = await layoutDocument(
      doc(texts),
      {},
      { plugins: testPlugins, resources, layoutCache: cache },
    );
    expect(cache.stats.hits).toBe(hits);
    expect(snapshot(result)).toBe(snapshot(await lay(texts)));
  });
});
